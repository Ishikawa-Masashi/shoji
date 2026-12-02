//! Git operations backing the sidebar's source-control view.
//!
//! Ported from the gitx-tauri implementation, with the file-level index
//! operations reimplemented on libgit2 instead of shelling out to `git` (no
//! subprocesses means no stray console windows on Windows and no dependency on
//! a `git` binary being on PATH).
//!
//! Every entry point takes a filesystem path and rediscovers the repository:
//! `git2::Repository` is not `Send`, so it cannot be cached across the async
//! command boundary. Discovery also means the caller can pass any directory
//! inside the working tree, not just its root.

use git2::{Repository, Status};
use serde::Serialize;
use std::path::{Path, PathBuf};

/// A path's state in the index or working tree. A path shows up twice when it
/// has both staged and unstaged changes.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitFileStatus {
    pub path: String,
    pub status: String,
    pub staged: bool,
}

/// HEAD summary shown in the panel header.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHead {
    /// Branch name, or the short commit id when HEAD is detached.
    pub branch: String,
    pub detached: bool,
    /// Upstream tracking branch, when the current branch has one.
    pub upstream: Option<String>,
    /// Commits ahead of / behind the upstream. Zero without an upstream.
    pub ahead: usize,
    pub behind: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommit {
    pub id: String,
    pub message: String,
    pub author: String,
    pub email: String,
    /// Unix seconds as a string — ids and timestamps stay strings so the
    /// renderer never has to worry about precision loss.
    pub timestamp: String,
    pub parents: Vec<String>,
    pub branches: Vec<String>,
    pub tags: Vec<String>,
    /// Column this commit occupies in the history graph.
    pub lane: usize,
    pub lines: Vec<GraphLine>,
}

/// One segment of the history graph drawn beside a commit row.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphLine {
    /// True for the half above the commit dot, false for the half below.
    pub upper: bool,
    pub from: usize,
    pub to: usize,
    pub color: usize,
}

/// A file touched by a commit, with its per-line diff.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFile {
    pub path: String,
    pub old_path: Option<String>,
    pub status: String,
    pub additions: usize,
    pub deletions: usize,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub old_lineno: Option<u32>,
    pub new_lineno: Option<u32>,
    /// '+', '-' or ' ' — hunk headers arrive as 'H'.
    pub origin: String,
    pub content: String,
}

fn err(message: impl AsRef<str>) -> git2::Error {
    git2::Error::from_str(message.as_ref())
}

/// Open the repository containing `path`. Walks up from `path`, so a project
/// directory nested inside a working tree resolves to its repository.
pub fn open(path: &str) -> Result<Repository, git2::Error> {
    Repository::discover(path)
}

/// Whether `path` is inside a git working tree.
pub fn is_repository(path: &str) -> bool {
    Repository::discover(path).is_ok()
}

fn workdir(repo: &Repository) -> Result<PathBuf, git2::Error> {
    repo.workdir()
        .map(Path::to_path_buf)
        .ok_or_else(|| err("Repository has no working directory (bare repository)"))
}

/// Absolute path of the working tree root, so the renderer can resolve the
/// repo-relative paths in `GitFileStatus` against something openable.
pub fn root_path(repo: &Repository) -> Result<String, git2::Error> {
    Ok(workdir(repo)?.to_string_lossy().replace('\\', "/"))
}

pub fn head(repo: &Repository) -> Result<GitHead, git2::Error> {
    let head_ref = match repo.head() {
        Ok(head_ref) => head_ref,
        // An empty repository has no HEAD commit yet
        Err(_) => {
            return Ok(GitHead {
                branch: "main".to_string(),
                detached: false,
                upstream: None,
                ahead: 0,
                behind: 0,
            })
        }
    };

    let detached = repo.head_detached().unwrap_or(false);
    if detached {
        let short = head_ref
            .peel_to_commit()
            .map(|commit| {
                let id = commit.id().to_string();
                id.chars().take(7).collect::<String>()
            })
            .unwrap_or_else(|_| "HEAD".to_string());
        return Ok(GitHead {
            branch: short,
            detached: true,
            upstream: None,
            ahead: 0,
            behind: 0,
        });
    }

    let branch_name = head_ref.shorthand().unwrap_or("HEAD").to_string();

    let mut upstream = None;
    let mut ahead = 0;
    let mut behind = 0;
    if let Ok(branch) = repo.find_branch(&branch_name, git2::BranchType::Local) {
        if let Ok(tracked) = branch.upstream() {
            upstream = tracked.name().ok().flatten().map(str::to_string);
            if let (Some(local_oid), Some(upstream_oid)) =
                (branch.get().target(), tracked.get().target())
            {
                if let Ok((a, b)) = repo.graph_ahead_behind(local_oid, upstream_oid) {
                    ahead = a;
                    behind = b;
                }
            }
        }
    }

    Ok(GitHead {
        branch: branch_name,
        detached: false,
        upstream,
        ahead,
        behind,
    })
}

fn format_status(status: Status) -> String {
    if status.is_conflicted() {
        "conflicted".to_string()
    } else if status.is_index_new() || status.is_wt_new() {
        "added".to_string()
    } else if status.is_index_deleted() || status.is_wt_deleted() {
        "deleted".to_string()
    } else if status.is_index_renamed() || status.is_wt_renamed() {
        "renamed".to_string()
    } else if status.is_index_modified() || status.is_wt_modified() {
        "modified".to_string()
    } else {
        "unknown".to_string()
    }
}

/// Index and working-tree changes. Untracked files are included; ignored files
/// are not.
pub fn status(repo: &Repository) -> Result<Vec<GitFileStatus>, git2::Error> {
    let mut options = git2::StatusOptions::new();
    options
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(false)
        .renames_head_to_index(true)
        .renames_index_to_workdir(true);

    let mut files = Vec::new();
    for entry in repo.statuses(Some(&mut options))?.iter() {
        let Some(path) = entry.path() else { continue };
        let status = entry.status();

        if status.is_index_new()
            || status.is_index_modified()
            || status.is_index_deleted()
            || status.is_index_renamed()
            || status.is_index_typechange()
        {
            files.push(GitFileStatus {
                path: path.to_string(),
                status: format_status(status),
                staged: true,
            });
        }

        if status.is_wt_new()
            || status.is_wt_modified()
            || status.is_wt_deleted()
            || status.is_wt_renamed()
            || status.is_wt_typechange()
            || status.is_conflicted()
        {
            files.push(GitFileStatus {
                path: path.to_string(),
                status: format_status(status),
                staged: false,
            });
        }
    }

    Ok(files)
}

/// The two sides of a change, for a side-by-side diff view.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitFileVersions {
    /// Left side: HEAD when staged, the index otherwise. Empty for an addition.
    pub original: String,
    /// Right side: the index when staged, the working tree otherwise. Empty for
    /// a deletion.
    pub modified: String,
    /// Either side is binary, so the strings are empty and no diff can be shown.
    pub binary: bool,
}

/// Read a blob out of a tree, or None when the path is absent from it.
fn blob_at(repo: &Repository, tree: Option<&git2::Tree>, path: &str) -> Option<Vec<u8>> {
    let entry = tree?.get_path(Path::new(path)).ok()?;
    let blob = repo.find_blob(entry.id()).ok()?;
    Some(blob.content().to_vec())
}

fn decode(content: Option<Vec<u8>>) -> (String, bool) {
    match content {
        None => (String::new(), false),
        // git's own heuristic: a NUL byte means binary
        Some(bytes) if bytes.contains(&0) => (String::new(), true),
        Some(bytes) => (String::from_utf8_lossy(&bytes).into_owned(), false),
    }
}

/// Both sides of a path's change, as text. `staged` compares HEAD against the
/// index; otherwise the index against the working tree.
pub fn file_versions(
    repo: &Repository,
    path: &str,
    staged: bool,
) -> Result<GitFileVersions, git2::Error> {
    let head_tree = repo.head().ok().and_then(|head| head.peel_to_tree().ok());
    let index = repo.index()?;
    let index_blob = index
        .get_path(Path::new(path), 0)
        .and_then(|entry| repo.find_blob(entry.id).ok().map(|b| b.content().to_vec()));

    let (original, modified) = if staged {
        (blob_at(repo, head_tree.as_ref(), path), index_blob)
    } else {
        let file = workdir(repo)?.join(path);
        // A deleted file has no working-tree side
        let working = std::fs::read(&file).ok();
        (index_blob, working)
    };

    let (original, original_binary) = decode(original);
    let (modified, modified_binary) = decode(modified);

    Ok(GitFileVersions {
        original,
        modified,
        binary: original_binary || modified_binary,
    })
}

fn is_untracked(repo: &Repository, path: &str) -> Result<bool, git2::Error> {
    let mut options = git2::StatusOptions::new();
    options.include_untracked(true).pathspec(path);
    Ok(repo
        .statuses(Some(&mut options))?
        .iter()
        .any(|entry| entry.path() == Some(path) && entry.status().is_wt_new()))
}

/// Stage a path. Deletions are staged as removals, everything else as adds.
pub fn stage(repo: &Repository, paths: &[String]) -> Result<(), git2::Error> {
    let mut index = repo.index()?;
    let workdir = workdir(repo)?;
    for path in paths {
        if workdir.join(path).exists() {
            index.add_path(Path::new(path))?;
        } else {
            index.remove_path(Path::new(path))?;
        }
    }
    // One write for the whole batch — the index is serialized in full each time
    index.write()
}

/// Unstage paths, leaving the working tree untouched.
pub fn unstage(repo: &Repository, paths: &[String]) -> Result<(), git2::Error> {
    match repo.head() {
        Ok(head_ref) => {
            let commit = head_ref.peel(git2::ObjectType::Commit)?;
            repo.reset_default(Some(&commit), paths)
        }
        // Before the first commit there is nothing to reset to — drop the entries
        Err(_) => {
            let mut index = repo.index()?;
            for path in paths {
                index.remove_path(Path::new(path))?;
            }
            index.write()
        }
    }
}

/// Discard working-tree changes for a path, restoring it from the index.
/// Untracked files are deleted, since the index holds no copy to restore.
pub fn discard(repo: &Repository, path: &str) -> Result<(), git2::Error> {
    if is_untracked(repo, path)? {
        let file = workdir(repo)?.join(path);
        return std::fs::remove_file(&file)
            .map_err(|e| err(format!("Failed to delete {}: {}", path, e)));
    }

    let mut checkout = git2::build::CheckoutBuilder::new();
    checkout.force().path(path);
    repo.checkout_index(None, Some(&mut checkout))
}

/// Commit whatever is staged. `amend` replaces the current HEAD commit instead
/// of adding one. Returns the new commit id.
pub fn commit(repo: &Repository, message: &str, amend: bool) -> Result<String, git2::Error> {
    if message.trim().is_empty() {
        return Err(err("Commit message is empty"));
    }

    let mut index = repo.index()?;
    let tree = repo.find_tree(index.write_tree()?)?;
    // Fails with a clear message when user.name / user.email are unset
    let signature = repo.signature()?;

    let oid = if amend {
        let head = repo
            .head()
            .and_then(|head| head.peel_to_commit())
            .map_err(|_| err("Nothing to amend — the repository has no commits yet"))?;
        head.amend(
            Some("HEAD"),
            Some(&signature),
            Some(&signature),
            None,
            Some(message),
            Some(&tree),
        )?
    } else {
        let parent = repo.head().ok().and_then(|head| head.peel_to_commit().ok());
        let parents: Vec<&git2::Commit> = parent.iter().collect();
        repo.commit(Some("HEAD"), &signature, &signature, message, &tree, &parents)?
    };

    Ok(oid.to_string())
}

/// Commit history across all local branches, newest first, with graph geometry
/// already resolved.
pub fn commits(repo: &Repository, limit: usize) -> Result<Vec<GitCommit>, git2::Error> {
    let mut revwalk = repo.revwalk()?;
    let mut pushed = false;
    for branch in repo.branches(Some(git2::BranchType::Local))? {
        let (branch, _) = branch?;
        if let Some(target) = branch.get().target() {
            revwalk.push(target)?;
            pushed = true;
        }
    }
    // Detached HEAD has no local branch pointing at it
    if !pushed {
        if let Ok(head) = repo.head() {
            if let Some(target) = head.target() {
                revwalk.push(target)?;
            }
        }
    }
    // TOPOLOGICAL alongside TIME so a parent never precedes its child. Commits
    // made within the same second are otherwise ordered arbitrarily, which the
    // lane algorithm below reads as an unrelated branch.
    revwalk.set_sorting(git2::Sort::TIME | git2::Sort::TOPOLOGICAL)?;

    let mut branch_refs: std::collections::HashMap<git2::Oid, Vec<String>> = Default::default();
    for branch in repo.branches(None)? {
        let (branch, _) = branch?;
        if let (Ok(Some(name)), Some(target)) = (branch.name(), branch.get().target()) {
            branch_refs.entry(target).or_default().push(name.to_string());
        }
    }

    let mut tag_refs: std::collections::HashMap<git2::Oid, Vec<String>> = Default::default();
    repo.tag_foreach(|oid, name| {
        if let Ok(name) = std::str::from_utf8(name) {
            if let Some(tag) = name.strip_prefix("refs/tags/") {
                tag_refs.entry(oid).or_default().push(tag.to_string());
            }
        }
        true
    })?;

    let mut result = Vec::new();
    for oid in revwalk.take(limit) {
        let oid = oid?;
        let commit = repo.find_commit(oid)?;
        result.push(GitCommit {
            id: oid.to_string(),
            message: commit.message().unwrap_or("").to_string(),
            author: commit.author().name().unwrap_or("").to_string(),
            email: commit.author().email().unwrap_or("").to_string(),
            timestamp: commit.time().seconds().to_string(),
            parents: commit.parents().map(|p| p.id().to_string()).collect(),
            branches: branch_refs.get(&oid).cloned().unwrap_or_default(),
            tags: tag_refs.get(&oid).cloned().unwrap_or_default(),
            lane: 0,
            lines: Vec::new(),
        });
    }

    calculate_lanes(&mut result);
    Ok(result)
}

/// Assign each commit a graph column and the line segments that connect it to
/// its neighbours. Walks the list newest-first, keeping a set of open lanes
/// where each lane remembers the commit it is still waiting to reach.
fn calculate_lanes(commits: &mut [GitCommit]) {
    struct Lane {
        /// Commit this lane is waiting for, or None once it has been consumed.
        sha: Option<String>,
        color: usize,
    }

    let mut lanes: Vec<Option<Lane>> = Vec::new();
    let mut next_color = 0;

    for commit in commits.iter_mut() {
        let mut next_lanes: Vec<Option<Lane>> = Vec::new();
        let mut current_lane: Option<usize> = None;
        let mut current_color = 0;
        let mut lines: Vec<GraphLine> = Vec::new();

        for (index, lane) in lanes.iter().enumerate() {
            let Some(lane) = lane else {
                next_lanes.push(None);
                continue;
            };

            if lane.sha.as_deref() != Some(commit.id.as_str()) {
                // Unrelated lane — carry it straight down
                next_lanes.push(Some(Lane {
                    sha: lane.sha.clone(),
                    color: lane.color,
                }));
                let to = next_lanes.len() - 1;
                lines.push(GraphLine {
                    upper: true,
                    from: index,
                    to,
                    color: lane.color,
                });
                lines.push(GraphLine {
                    upper: false,
                    from: to,
                    to,
                    color: lane.color,
                });
                continue;
            }

            match current_lane {
                // First lane waiting for this commit becomes its own lane
                None => {
                    next_lanes.push(Some(Lane {
                        sha: None,
                        color: lane.color,
                    }));
                    let to = next_lanes.len() - 1;
                    current_lane = Some(to);
                    current_color = lane.color;
                    lines.push(GraphLine {
                        upper: true,
                        from: index,
                        to,
                        color: lane.color,
                    });
                    if !commit.parents.is_empty() {
                        lines.push(GraphLine {
                            upper: false,
                            from: to,
                            to,
                            color: lane.color,
                        });
                    }
                }
                // Further lanes merge into it
                Some(target) => lines.push(GraphLine {
                    upper: true,
                    from: index,
                    to: target,
                    color: lane.color,
                }),
            }
        }

        // A branch tip is waited on by nobody, so it opens a new lane
        if current_lane.is_none() && !commit.parents.is_empty() {
            next_lanes.push(Some(Lane {
                sha: None,
                color: next_color,
            }));
            let to = next_lanes.len() - 1;
            current_lane = Some(to);
            current_color = next_color;
            lines.push(GraphLine {
                upper: false,
                from: to,
                to,
                color: next_color,
            });
            next_color += 1;
        }

        commit.lane = current_lane.unwrap_or(0);
        commit.lines = lines;

        // The commit's lane continues downward waiting for its first parent
        if let Some(lane_index) = current_lane {
            match commit.parents.first() {
                Some(first_parent) => {
                    if let Some(Some(lane)) = next_lanes.get_mut(lane_index) {
                        lane.sha = Some(first_parent.clone());
                    }
                }
                // Root commit — the lane ends here
                None => next_lanes[lane_index] = None,
            }
        }

        // Merge parents either join an existing lane or open one
        for parent in commit.parents.iter().skip(1) {
            let existing = next_lanes.iter().position(|lane| {
                lane.as_ref().and_then(|lane| lane.sha.as_deref()) == Some(parent.as_str())
            });

            let (target, color) = match existing {
                Some(index) => {
                    let color = next_lanes[index]
                        .as_ref()
                        .map(|lane| lane.color)
                        .unwrap_or(current_color);
                    (index, color)
                }
                None => {
                    let lane = Some(Lane {
                        sha: Some(parent.clone()),
                        color: next_color,
                    });
                    let index = match next_lanes.iter().position(Option::is_none) {
                        Some(free) => {
                            next_lanes[free] = lane;
                            free
                        }
                        None => {
                            next_lanes.push(lane);
                            next_lanes.len() - 1
                        }
                    };
                    next_color += 1;
                    (index, next_lanes[index].as_ref().map(|l| l.color).unwrap_or(0))
                }
            };

            if let Some(from) = current_lane {
                commit.lines.push(GraphLine {
                    upper: false,
                    from,
                    to: target,
                    color,
                });
            }
        }

        lanes = next_lanes;
    }
}

/// Per-file diffs for one commit, against its first parent.
pub fn commit_diff(repo: &Repository, commit_id: &str) -> Result<Vec<CommitFile>, git2::Error> {
    let commit = repo.find_commit(git2::Oid::from_str(commit_id)?)?;
    let tree = commit.tree()?;
    let parent_tree = commit.parent(0).ok().and_then(|parent| parent.tree().ok());

    let mut options = git2::DiffOptions::new();
    let diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), Some(&mut options))?;

    let mut files: Vec<CommitFile> = Vec::new();
    diff.print(git2::DiffFormat::Patch, |delta, hunk, line| {
        let path = delta
            .new_file()
            .path()
            .or_else(|| delta.old_file().path())
            .map(|path| path.to_string_lossy().to_string())
            .unwrap_or_default();

        if files.last().map(|file| file.path.as_str()) != Some(path.as_str()) {
            let old_path = delta
                .old_file()
                .path()
                .map(|old| old.to_string_lossy().to_string())
                .filter(|old| *old != path);
            files.push(CommitFile {
                path,
                old_path,
                status: delta_status(delta.status()),
                additions: 0,
                deletions: 0,
                lines: Vec::new(),
            });
        }

        let Some(file) = files.last_mut() else {
            return true;
        };
        let content = String::from_utf8_lossy(line.content()).to_string();

        match line.origin() {
            '+' => {
                file.additions += 1;
                file.lines.push(DiffLine {
                    old_lineno: line.old_lineno(),
                    new_lineno: line.new_lineno(),
                    origin: "+".to_string(),
                    content,
                });
            }
            '-' => {
                file.deletions += 1;
                file.lines.push(DiffLine {
                    old_lineno: line.old_lineno(),
                    new_lineno: line.new_lineno(),
                    origin: "-".to_string(),
                    content,
                });
            }
            ' ' => file.lines.push(DiffLine {
                old_lineno: line.old_lineno(),
                new_lineno: line.new_lineno(),
                origin: " ".to_string(),
                content,
            }),
            // Hunk headers arrive once per hunk; file headers are dropped
            _ if hunk.is_some()
                && line.old_lineno().is_none()
                && line.new_lineno().is_none()
                && content.starts_with("@@") =>
            {
                file.lines.push(DiffLine {
                    old_lineno: None,
                    new_lineno: None,
                    origin: "H".to_string(),
                    content,
                });
            }
            _ => {}
        }
        true
    })?;

    Ok(files)
}

fn delta_status(status: git2::Delta) -> String {
    match status {
        git2::Delta::Added => "added",
        git2::Delta::Deleted => "deleted",
        git2::Delta::Modified => "modified",
        git2::Delta::Renamed => "renamed",
        git2::Delta::Copied => "copied",
        git2::Delta::Typechange => "typechange",
        _ => "unknown",
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A repository with one commit, in a temp dir that is cleaned up on drop.
    struct TempRepo {
        dir: PathBuf,
        repo: Repository,
    }

    impl TempRepo {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("shoji-git-test-{}-{}", name, std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            let repo = Repository::init(&dir).unwrap();
            {
                let mut config = repo.config().unwrap();
                config.set_str("user.name", "Test").unwrap();
                config.set_str("user.email", "test@example.com").unwrap();
            }
            Self { dir, repo }
        }

        fn write(&self, name: &str, contents: &str) {
            std::fs::write(self.dir.join(name), contents).unwrap();
        }
    }

    impl Drop for TempRepo {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn reports_untracked_then_staged_files() {
        let repo = TempRepo::new("status");
        repo.write("a.txt", "hello\n");

        let untracked = status(&repo.repo).unwrap();
        assert_eq!(untracked.len(), 1);
        assert_eq!(untracked[0].path, "a.txt");
        assert_eq!(untracked[0].status, "added");
        assert!(!untracked[0].staged);

        stage(&repo.repo, &["a.txt".to_string()]).unwrap();

        let staged = status(&repo.repo).unwrap();
        assert_eq!(staged.len(), 1);
        assert!(staged[0].staged);
    }

    #[test]
    fn unstage_keeps_the_working_tree_change() {
        let repo = TempRepo::new("unstage");
        repo.write("a.txt", "hello\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();

        unstage(&repo.repo, &["a.txt".to_string()]).unwrap();

        let files = status(&repo.repo).unwrap();
        assert_eq!(files.len(), 1);
        assert!(!files[0].staged);
        assert!(repo.dir.join("a.txt").exists());
    }

    #[test]
    fn commit_clears_the_staged_changes() {
        let repo = TempRepo::new("commit");
        repo.write("a.txt", "hello\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();

        let id = commit(&repo.repo, "first commit", false).unwrap();

        assert_eq!(id.len(), 40);
        assert!(status(&repo.repo).unwrap().is_empty());
        let log = commits(&repo.repo, 10).unwrap();
        assert_eq!(log.len(), 1);
        assert_eq!(log[0].message, "first commit");
        assert_eq!(log[0].lane, 0);
    }

    #[test]
    fn commit_rejects_an_empty_message() {
        let repo = TempRepo::new("empty-message");
        repo.write("a.txt", "hello\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();

        assert!(commit(&repo.repo, "   ", false).is_err());
    }

    #[test]
    fn discard_restores_a_tracked_file_and_deletes_an_untracked_one() {
        let repo = TempRepo::new("discard");
        repo.write("a.txt", "hello\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();
        commit(&repo.repo, "first", false).unwrap();

        repo.write("a.txt", "changed\n");
        repo.write("b.txt", "new\n");

        discard(&repo.repo, "a.txt").unwrap();
        discard(&repo.repo, "b.txt").unwrap();

        assert_eq!(std::fs::read_to_string(repo.dir.join("a.txt")).unwrap(), "hello\n");
        assert!(!repo.dir.join("b.txt").exists());
        assert!(status(&repo.repo).unwrap().is_empty());
    }

    #[test]
    fn file_versions_compares_the_index_against_the_working_tree() {
        let repo = TempRepo::new("versions-unstaged");
        repo.write("a.txt", "one\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();
        commit(&repo.repo, "first", false).unwrap();
        repo.write("a.txt", "two\n");

        let versions = file_versions(&repo.repo, "a.txt", false).unwrap();

        assert_eq!(versions.original, "one\n");
        assert_eq!(versions.modified, "two\n");
        assert!(!versions.binary);
    }

    #[test]
    fn file_versions_compares_head_against_the_index_when_staged() {
        let repo = TempRepo::new("versions-staged");
        repo.write("a.txt", "one\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();
        commit(&repo.repo, "first", false).unwrap();
        repo.write("a.txt", "two\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();

        let versions = file_versions(&repo.repo, "a.txt", true).unwrap();

        assert_eq!(versions.original, "one\n");
        assert_eq!(versions.modified, "two\n");
    }

    #[test]
    fn file_versions_leaves_the_missing_side_empty() {
        let repo = TempRepo::new("versions-added");
        repo.write("new.txt", "fresh\n");
        stage(&repo.repo, &["new.txt".to_string()]).unwrap();

        // Added: nothing in HEAD to compare against
        let added = file_versions(&repo.repo, "new.txt", true).unwrap();
        assert_eq!(added.original, "");
        assert_eq!(added.modified, "fresh\n");

        commit(&repo.repo, "first", false).unwrap();
        std::fs::remove_file(repo.dir.join("new.txt")).unwrap();

        // Deleted: nothing in the working tree
        let deleted = file_versions(&repo.repo, "new.txt", false).unwrap();
        assert_eq!(deleted.original, "fresh\n");
        assert_eq!(deleted.modified, "");
    }

    #[test]
    fn file_versions_shows_an_untracked_file_as_all_new() {
        let repo = TempRepo::new("versions-untracked");
        repo.write("fresh.txt", "one\ntwo\n");

        // Nothing in the index yet, so the whole file is the right-hand side
        let versions = file_versions(&repo.repo, "fresh.txt", false).unwrap();

        assert_eq!(versions.original, "");
        assert_eq!(versions.modified, "one\ntwo\n");
        assert!(!versions.binary);
    }

    #[test]
    fn file_versions_flags_binary_content() {
        let repo = TempRepo::new("versions-binary");
        std::fs::write(repo.dir.join("blob.bin"), [0x00, 0x01, 0x02]).unwrap();
        stage(&repo.repo, &["blob.bin".to_string()]).unwrap();

        let versions = file_versions(&repo.repo, "blob.bin", true).unwrap();

        assert!(versions.binary);
        assert_eq!(versions.modified, "");
    }

    #[test]
    fn head_reports_the_current_branch() {
        let repo = TempRepo::new("head");
        repo.write("a.txt", "hello\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();
        commit(&repo.repo, "first", false).unwrap();

        let head = head(&repo.repo).unwrap();

        assert!(!head.detached);
        assert!(head.upstream.is_none());
        assert_eq!(head.ahead, 0);
        assert_eq!(head.behind, 0);
    }

    #[test]
    fn commit_diff_lists_changed_files_with_counts() {
        let repo = TempRepo::new("commit-diff");
        repo.write("a.txt", "one\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();
        let id = commit(&repo.repo, "first", false).unwrap();

        let files = commit_diff(&repo.repo, &id).unwrap();

        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "a.txt");
        assert_eq!(files[0].additions, 1);
        assert_eq!(files[0].deletions, 0);
    }

    #[test]
    fn commit_diff_keeps_only_hunk_headers_as_header_lines() {
        let repo = TempRepo::new("commit-diff-hunks");
        repo.write("a.txt", "one\n");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();
        commit(&repo.repo, "first", false).unwrap();
        // No trailing newline, so the hunk also carries a "\ No newline at end
        // of file" marker: only the "@@" line may become a header line.
        repo.write("a.txt", "two");
        stage(&repo.repo, &["a.txt".to_string()]).unwrap();
        let id = commit(&repo.repo, "second", false).unwrap();

        let files = commit_diff(&repo.repo, &id).unwrap();

        let headers: Vec<&DiffLine> = files[0].lines.iter().filter(|l| l.origin == "H").collect();
        assert_eq!(headers.len(), 1);
        assert!(headers[0].content.starts_with("@@"));
        assert_eq!(files[0].lines[0].origin, "H");
    }

    #[test]
    fn is_repository_follows_discovery_from_a_subdirectory() {
        let repo = TempRepo::new("discover");
        let nested = repo.dir.join("nested/deeper");
        std::fs::create_dir_all(&nested).unwrap();

        assert!(is_repository(nested.to_str().unwrap()));
        assert!(!is_repository(std::env::temp_dir().to_str().unwrap()));
    }

    #[test]
    fn lanes_stay_in_one_column_for_a_linear_history() {
        let repo = TempRepo::new("lanes");
        for i in 0..3 {
            repo.write("a.txt", &format!("line {}\n", i));
            stage(&repo.repo, &["a.txt".to_string()]).unwrap();
            commit(&repo.repo, &format!("commit {}", i), false).unwrap();
        }

        let log = commits(&repo.repo, 10).unwrap();

        // Newest first, and every commit shares the single lane
        assert_eq!(
            log.iter().map(|c| c.message.trim()).collect::<Vec<_>>(),
            vec!["commit 2", "commit 1", "commit 0"]
        );
        assert!(log.iter().all(|commit| commit.lane == 0));
        // The root commit has no parent, so it draws no descending segment
        let root = log.last().unwrap();
        assert!(root.parents.is_empty());
        assert!(root.lines.iter().all(|line| line.upper));
    }
}

