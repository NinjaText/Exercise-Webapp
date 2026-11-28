"use client";

import { useSyncExternalStore } from "react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";

const tooltipStyle = {
  backgroundColor: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: "12px",
  color: "var(--foreground)",
  fontSize: "12px",
  boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
};

const axisTick = { fill: "var(--muted-foreground)", fontSize: 11 };

const noop = () => () => {};
/** False during SSR and the hydrating render, true once the page is interactive. */
function useHydrated() {
  return useSyncExternalStore(noop, () => true, () => false);
}

/**
 * ResponsiveContainer measures its parent in an effect, so the server HTML
 * (and the hydrating render) is an empty box: the cards looked blank until
 * the charts mounted. A same-height skeleton fills that gap instead.
 */
function ChartFrame({ height, children }: { height: number; children: React.ReactElement }) {
  if (!useHydrated()) return <Skeleton className="w-full" style={{ height }} aria-hidden />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      {children}
    </ResponsiveContainer>
  );
}

export function UserGrowthChart({ data }: { data: { month: string; users: number }[] }) {
  return (
    <ChartFrame height={220}>
      <LineChart data={data} margin={{ top: 5, right: 5, bottom: 5, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis dataKey="month" tick={axisTick} axisLine={false} tickLine={false} />
        <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: "var(--muted)" }} />
        <Line type="monotone" dataKey="users" stroke="var(--chart-2)" strokeWidth={2.5}
          dot={{ fill: "var(--chart-2)", r: 4, strokeWidth: 0 }}
          activeDot={{ r: 6, fill: "var(--chart-2)" }} name="New Users" />
      </LineChart>
    </ChartFrame>
  );
}

export function ProgramCreationChart({ data }: { data: { month: string; programs: number }[] }) {
  return (
    <ChartFrame height={220}>
      <BarChart data={data} margin={{ top: 5, right: 5, bottom: 5, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis dataKey="month" tick={axisTick} axisLine={false} tickLine={false} />
        <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)" }} />
        <Bar dataKey="programs" fill="var(--chart-1)" radius={[4, 4, 0, 0]} name="Programs Created" />
      </BarChart>
    </ChartFrame>
  );
}

export function SessionActivityChart({ data }: { data: { month: string; sessions: number }[] }) {
  return (
    <ChartFrame height={220}>
      <BarChart data={data} margin={{ top: 5, right: 5, bottom: 5, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis dataKey="month" tick={axisTick} axisLine={false} tickLine={false} />
        <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)" }} />
        <Bar dataKey="sessions" fill="var(--chart-3)" radius={[4, 4, 0, 0]} name="Sessions Completed" />
      </BarChart>
    </ChartFrame>
  );
}

export function RoleDistributionChart({ data }: { data: { name: string; value: number; color: string }[] }) {
  return (
    <ChartFrame height={220}>
      <PieChart>
        <Pie data={data} cx="50%" cy="50%" innerRadius={60} outerRadius={90} paddingAngle={3} dataKey="value">
          {data.map((entry, index) => (
            <Cell key={`cell-${index}`} fill={entry.color} />
          ))}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} />
        <Legend iconType="circle" iconSize={8}
          formatter={(value) => <span style={{ color: "var(--muted-foreground)", fontSize: 12 }}>{value}</span>} />
      </PieChart>
    </ChartFrame>
  );
}
