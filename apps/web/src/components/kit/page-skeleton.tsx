import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { card } from "./surface";

/** What a page shows while its data loads: the page header's shape, then a card of rows. */
export function PageSkeleton() {
  return (
    <div className="flex w-full flex-1 flex-col gap-4 py-6" aria-busy>
      <div className="flex flex-col gap-2 pb-2">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      <SectionSkeleton />
    </div>
  );
}

/** The same for a part of a page, such as a record's tab: a card of rows as wide as the page. */
export function SectionSkeleton() {
  return (
    <div className={cn("flex w-full flex-col gap-3 p-6", card)} aria-busy>
      <Skeleton className="h-5 w-56" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
    </div>
  );
}
