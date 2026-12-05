import { cn } from "@/lib/utils"
import { dayOfMonth, monthShort } from "@/lib/format"

export function DateBlock({
  date,
  className,
}: {
  date: string
  className?: string
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-md border bg-secondary/70 font-mono",
        className,
      )}
    >
      <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {monthShort(date)}
      </span>
      <span className="text-base font-medium leading-none tracking-tight">
        {dayOfMonth(date)}
      </span>
    </div>
  )
}
