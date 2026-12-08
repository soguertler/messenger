const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const datedWeekday = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

function calendarDay(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function formatSeparatorDate(date: Date, today: Date) {
  const daysAgo = (calendarDay(today) - calendarDay(date)) / 86_400_000;
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  if (daysAgo > 1 && daysAgo < 7) return weekday.format(date);
  return datedWeekday.format(date);
}

export interface DateSeparatorProps {
  date: Date;
  today?: Date;
}

export function DateSeparator({ date, today = new Date() }: DateSeparatorProps) {
  return (
    <div className="timeline-date-separator">
      <time
        dateTime={date.toLocaleDateString("en-CA")}
        title={date.toLocaleDateString("en", { dateStyle: "full" })}
      >
        {formatSeparatorDate(date, today)}
      </time>
    </div>
  );
}
