"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { CopyField } from "@/components/copy-field";
import { PageContent } from "@/components/kit/page-content";
import { Panel } from "@/components/kit/panel";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { components } from "@/lib/api/schema";
import { formatBytes, formatDay } from "@/lib/format";
import { cn } from "@/lib/utils";

type Database = components["schemas"]["DatabaseDto"];
type Size = components["schemas"]["InstanceSizeDto"];

/** A reading's day on the axis, in UTC as the API reads it: "Dec 13". */
const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

const series = [
  { title: "Database", value: (size: Size) => size.databaseBytes },
  { title: "Filestore", value: (size: Size) => size.filestoreBytes },
] as const;

/**
 * An instance's Database tab (decision 0010, point 5): its size now and over
 * the last 30 days, from Zillsh's daily readings, beside how to connect to it.
 * Before the first reading, the size panel says when one comes. Without sizes
 * (an instance in the cluster), only the connection shows.
 */
export function InstanceDatabase({
  database,
  hasDatabase,
  sizes: withSizes = true,
  cluster = false,
  shellHref,
}: {
  database: Database;
  /** Whether an update has created it yet. */
  hasDatabase: boolean;
  /** Whether Zillsh reads its sizes. */
  sizes?: boolean;
  /** Whether it is in the cluster's Postgres, reached with kubectl, rather than on a server. */
  cluster?: boolean;
  /** The Shell tab, when the role may open one. */
  shellHref: string | null;
}) {
  const [asTable, setAsTable] = useState(false);
  const { sizes } = database;
  const latest = sizes.at(-1);

  return (
    <PageContent>
      <div className={cn("grid gap-4", withSizes && "xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]")}>
        {withSizes && (
          <Panel
            title="Size"
            action={
              latest && (
                <Button variant="ghost" size="sm" className="-mr-2.5" onClick={() => setAsTable(!asTable)}>
                  {asTable ? "Show charts" : "Show as a table"}
                </Button>
              )
            }
          >
            {!latest ? (
              <p className="text-muted-foreground">
                {hasDatabase
                  ? "No reading yet. Zillsh reads the database's and the filestore's sizes once a day."
                  : "No database yet: the instance's first update creates it."}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
                  <dl className="flex flex-wrap gap-x-10 gap-y-3">
                    {series.map(({ title, value }) => (
                      <div key={title} className="flex flex-col">
                        <dt className="text-xs text-muted-foreground">{title}</dt>
                        <dd className="text-stat tabular-nums">{formatBytes(value(latest))}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-xs text-muted-foreground">
                    Read on {formatDay(`${latest.day}T00:00:00Z`)}. Zillsh reads them once a day.
                  </p>
                </div>
                {asTable ? (
                  <SizesTable sizes={sizes} />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {series.map(({ title, value }) => (
                      <SizeChart key={title} title={title} sizes={sizes} value={value} />
                    ))}
                  </div>
                )}
              </>
            )}
          </Panel>
        )}
        <Panel title="Connection">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2">
            {(
              [
                ["Database", database.name, true],
                ["Role", database.role, true],
                ["Postgres", database.postgresVersion ?? "Not known yet", false],
                ["Host", database.host, false],
                ["Port", String(database.port), true],
              ] as const
            ).map(([label, value, mono]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className={mono ? "font-mono [overflow-wrap:anywhere]" : undefined}>{value}</dd>
              </div>
            ))}
          </dl>
          <CopyField label={cluster ? "Connect with kubectl" : "Connect over SSH"} value={database.connectCommand} />
          <p className="text-xs text-muted-foreground">
            {cluster
              ? "Run it where kubectl may open a shell in the pods of the instances' namespace."
              : "Run it on the server as its management user. Postgres listens on the local socket only."}
            {shellHref && (
              <>
                {" "}
                In the{" "}
                <Link href={shellHref} className="font-medium text-primary hover:underline">
                  Shell tab
                </Link>
                , <span className="font-mono">psql</span> alone connects.
              </>
            )}
          </p>
        </Panel>
      </div>
    </PageContent>
  );
}

/** One size over the last 30 days, in the Metrics tab's style: one series, its value now in the caption. */
function SizeChart({ title, sizes, value }: { title: string; sizes: Size[]; value: (size: Size) => number }) {
  const titleId = useId();
  const rows = sizes.map((size) => ({ day: size.day, value: value(size) }));
  return (
    <figure aria-labelledby={titleId} className="flex flex-col gap-2">
      <figcaption className="flex items-baseline justify-between gap-2">
        <h3 id={titleId} className="font-medium">
          {title}
        </h3>
        <span className="text-xs text-muted-foreground">Last 30 days</span>
      </figcaption>
      <ChartContainer config={{ value: { label: title, color: "var(--chart-1)" } }} className="aspect-auto h-40 w-full">
        <AreaChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" tickFormatter={shortDay} tickLine={false} axisLine={false} minTickGap={32} />
          <YAxis width={56} domain={[0, "auto"]} tickFormatter={formatBytes} tickLine={false} axisLine={false} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                indicator="line"
                labelFormatter={(_, payload) => {
                  const day = payload?.[0]?.payload?.day;
                  return typeof day === "string" ? formatDay(`${day}T00:00:00Z`) : null;
                }}
                formatter={(amount) => <span className="font-medium text-foreground">{formatBytes(Number(amount))}</span>}
              />
            }
          />
          <Area
            dataKey="value"
            type="monotone"
            stroke="var(--color-value)"
            strokeWidth={2}
            fill="var(--color-value)"
            fillOpacity={0.1}
            // One or two readings draw no line yet: show them as dots, ringed in the surface color.
            dot={
              rows.length < 3
                ? { r: 4, strokeWidth: 2, stroke: "var(--card)", fill: "var(--color-value)", fillOpacity: 1 }
                : false
            }
            isAnimationActive={false}
          />
        </AreaChart>
      </ChartContainer>
    </figure>
  );
}

/** The same readings as the charts, newest first, for reading without them. */
function SizesTable({ sizes }: { sizes: Size[] }) {
  return (
    <div className="max-h-96 overflow-auto rounded-lg border">
      <table className="w-full tabular-nums">
        <caption className="sr-only">Daily readings of the last 30 days</caption>
        <thead className="sticky top-0 bg-rail text-xs text-muted-foreground">
          <tr className="border-b text-left">
            <th scope="col" className="h-10 px-4 font-medium">
              Day
            </th>
            {series.map(({ title }) => (
              <th key={title} scope="col" className="h-10 px-4 font-medium">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...sizes].reverse().map((size) => (
            <tr key={size.day} className="border-b last:border-0">
              <th scope="row" className="px-4 py-2 text-left font-normal text-muted-foreground">
                {formatDay(`${size.day}T00:00:00Z`)}
              </th>
              {series.map(({ title, value }) => (
                <td key={title} className="px-4 py-2">
                  {formatBytes(value(size))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
