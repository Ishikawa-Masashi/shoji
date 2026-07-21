import { GripVertical } from 'lucide-react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import type { GroupProps, SeparatorProps, Orientation } from 'react-resizable-panels'

import { cn } from '@/lib/utils'

// react-resizable-panels v4 controls the group's own flex-direction internally
// (display/flex-direction/flex-wrap/overflow cannot be overridden), so the
// wrapper only sizes the group and no longer toggles flex-col by orientation.
const ResizablePanelGroup = ({ className, ...props }: GroupProps): React.JSX.Element => (
  <Group className={cn('flex h-full w-full', className)} {...props} />
)

const ResizablePanel = Panel

// v4 dropped the `data-panel-group-direction` attribute the old orientation
// styling keyed off, so the consumer passes the group's orientation explicitly.
const ResizableHandle = ({
  withHandle,
  className,
  orientation = 'horizontal',
  ...props
}: SeparatorProps & {
  withHandle?: boolean
  orientation?: Orientation
}): React.JSX.Element => {
  const isVertical = orientation === 'vertical'
  return (
    <Separator
      className={cn(
        'relative flex items-center justify-center bg-border after:absolute after:left-1/2 after:top-1/2 after:-translate-x-1/2 after:-translate-y-1/2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1',
        isVertical
          ? 'h-px w-full after:h-1 after:w-full'
          : 'w-px after:h-full after:w-1',
        className
      )}
      {...props}
    >
      {withHandle && (
        <div className="z-10 flex h-4 w-3 items-center justify-center rounded-sm border bg-border">
          <GripVertical className={cn('h-2.5 w-2.5', isVertical && 'rotate-90')} />
        </div>
      )}
    </Separator>
  )
}

export { ResizablePanelGroup, ResizablePanel, ResizableHandle }
