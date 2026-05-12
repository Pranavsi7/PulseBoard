import { useState } from "react";
import { useParams, Link } from "wouter";
import {
  useGetProject,
  useGetMetricsSummary,
  useGetMetrics,
  useGetEndpointLeaderboard,
  useListAlertEvents,
  getGetMetricsSummaryQueryKey,
  getGetProjectQueryKey,
} from "@workspace/api-client-react";
import {
  LineChart, Line, BarChart, Bar, AreaChart, Area,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { format } from "date-fns";
import {
  Activity, AlertTriangle, BarChart2, Clock, TrendingUp,
  Zap, Link2, ArrowLeft,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

function StatCard({
  label,
  value,
  unit = "",
  icon: Icon,
  danger = false,
}: {
  label: string;
  value: number;
  unit?: string;
  icon: React.ComponentType<{ className?: string }>;
  danger?: boolean;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
        <Icon className={`h-4 w-4 ${danger ? "text-red-400" : "text-primary"}`} />
        {label}
      </div>
      <p className={`text-2xl font-bold ${danger ? "text-red-400" : "text-foreground"}`}>
        {typeof value === "number" ? value.toFixed(1) : value}
        {unit && <span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span>}
      </p>
    </div>
  );
}

const CHART_COLORS = {
  p50: "#22d3ee",
  p95: "#a78bfa",
  p99: "#f87171",
  requests: "#4ade80",
  errorRate: "#fb923c",
};

export function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const [timeRange] = useState("1h");

  const { data: project, isLoading: projectLoading } = useGetProject(id, {
    query: { enabled: !!id, queryKey: getGetProjectQueryKey(id) },
  });
  const { data: summary, isLoading: summaryLoading } = useGetMetricsSummary(id, {
    query: { enabled: !!id, queryKey: getGetMetricsSummaryQueryKey(id) },
  });
  const { data: metrics, isLoading: metricsLoading } = useGetMetrics(id, undefined, {
    query: { enabled: !!id, queryKey: ["getMetrics", id] },
  });
  const { data: endpoints, isLoading: endpointsLoading } = useGetEndpointLeaderboard(id, undefined, {
    query: { enabled: !!id, queryKey: ["getEndpointLeaderboard", id] },
  });
  const { data: alertEvents, isLoading: eventsLoading } = useListAlertEvents(id, undefined, {
    query: { enabled: !!id, queryKey: ["listAlertEvents", id] },
  });

  if (projectLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {[...Array(6)].map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <p className="text-muted-foreground">Project not found</p>
        <Link href="/projects" className="mt-4 text-primary hover:underline text-sm">
          Back to projects
        </Link>
      </div>
    );
  }

  // Group metrics by minute for charts
  const chartData = (metrics ?? []).reduce<
    Record<string, { time: string; p50: number; p95: number; p99: number; requests: number; errorRate: number }>
  >((acc, m) => {
    const key = format(new Date(m.minuteBucket), "HH:mm");
    if (!acc[key]) {
      acc[key] = { time: key, p50: 0, p95: 0, p99: 0, requests: 0, errorRate: 0 };
    }
    acc[key].p50 = Math.max(acc[key].p50, m.p50);
    acc[key].p95 = Math.max(acc[key].p95, m.p95);
    acc[key].p99 = Math.max(acc[key].p99, m.p99);
    acc[key].requests += m.requestCount;
    acc[key].errorRate = Math.max(acc[key].errorRate, m.errorRate * 100);
    return acc;
  }, {});
  const chartPoints = Object.values(chartData).slice(-60);

  const tooltipStyle = {
    backgroundColor: "hsl(225 15% 11%)",
    border: "1px solid hsl(225 15% 18%)",
    borderRadius: "8px",
    color: "#f1f5f9",
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <Link href="/projects" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-3 w-fit">
          <ArrowLeft className="h-3.5 w-3.5" /> Projects
        </Link>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{project.name}</h1>
            {project.description && (
              <p className="mt-1 text-sm text-muted-foreground">{project.description}</p>
            )}
          </div>
          <Link href={`/projects/${id}/alerts`}>
            <button className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground hover:text-foreground hover:border-primary/50 transition-all">
              <AlertTriangle className="h-4 w-4" />
              Alerts
            </button>
          </Link>
        </div>
      </div>

      {/* Summary Stats */}
      {summaryLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {[...Array(6)].map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
      ) : summary ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <StatCard label="P50 Latency" value={summary.avgP50} unit="ms" icon={Zap} />
          <StatCard label="P95 Latency" value={summary.avgP95} unit="ms" icon={Clock} />
          <StatCard label="P99 Latency" value={summary.avgP99} unit="ms" icon={Clock} />
          <StatCard label="Total Requests" value={summary.totalRequests} icon={BarChart2} />
          <StatCard
            label="Error Rate"
            value={summary.overallErrorRate * 100}
            unit="%"
            icon={AlertTriangle}
            danger={summary.overallErrorRate > 0.05}
          />
          <StatCard label="Active Routes" value={summary.activeRoutes} icon={Link2} />
        </div>
      ) : null}

      {/* Latency Chart */}
      <div className="rounded-lg border border-border bg-card p-5">
        <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-primary" />
          Latency over time (last {timeRange})
        </h3>
        {metricsLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : chartPoints.length === 0 ? (
          <div className="flex items-center justify-center h-48 text-muted-foreground text-sm">
            No metrics yet — start sending traces with your API key
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={chartPoints} margin={{ top: 5, right: 10, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(225 15% 15%)" />
              <XAxis
                dataKey="time"
                tick={{ fill: "#64748b", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tick={{ fill: "#64748b", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                unit="ms"
              />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} />
              <Line type="monotone" dataKey="p50" stroke={CHART_COLORS.p50} strokeWidth={2} dot={false} name="P50" />
              <Line type="monotone" dataKey="p95" stroke={CHART_COLORS.p95} strokeWidth={2} dot={false} name="P95" />
              <Line type="monotone" dataKey="p99" stroke={CHART_COLORS.p99} strokeWidth={2} dot={false} name="P99" />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Request Volume + Error Rate side by side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
            <Activity className="h-4 w-4 text-green-400" />
            Request volume per minute
          </h3>
          {metricsLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={chartPoints} margin={{ top: 5, right: 10, bottom: 5, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(225 15% 15%)" />
                <XAxis dataKey="time" tick={{ fill: "#64748b", fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fill: "#64748b", fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="requests" fill={CHART_COLORS.requests} radius={[3, 3, 0, 0]} name="Requests" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-orange-400" />
            Error rate %
          </h3>
          {metricsLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <ResponsiveContainer width="100%" height={180}>
              <AreaChart data={chartPoints} margin={{ top: 5, right: 10, bottom: 5, left: 0 }}>
                <defs>
                  <linearGradient id="errorGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_COLORS.errorRate} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={CHART_COLORS.errorRate} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(225 15% 15%)" />
                <XAxis dataKey="time" tick={{ fill: "#64748b", fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fill: "#64748b", fontSize: 10 }} tickLine={false} axisLine={false} unit="%" />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="errorRate" stroke={CHART_COLORS.errorRate} fill="url(#errorGrad)" strokeWidth={2} name="Error %" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Endpoint Leaderboard */}
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center gap-2">
          <BarChart2 className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">Endpoint leaderboard</h3>
        </div>
        {endpointsLoading ? (
          <div className="p-5 space-y-3">
            {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : !endpoints?.length ? (
          <div className="p-8 text-center text-sm text-muted-foreground">No endpoint data yet</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">Route</th>
                  <th className="px-5 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">Requests</th>
                  <th className="px-5 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">Avg ms</th>
                  <th className="px-5 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">P99 ms</th>
                  <th className="px-5 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">Error %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {endpoints.map((ep) => (
                  <tr key={ep.route} className="hover:bg-muted/30 transition-colors">
                    <td className="px-5 py-3 font-mono text-xs text-foreground">{ep.route}</td>
                    <td className="px-5 py-3 text-right text-foreground">{ep.requestCount.toLocaleString()}</td>
                    <td className="px-5 py-3 text-right text-foreground">{ep.avgLatency.toFixed(1)}</td>
                    <td className="px-5 py-3 text-right text-foreground">{ep.p99.toFixed(1)}</td>
                    <td className={`px-5 py-3 text-right font-medium ${ep.errorRate > 0.05 ? "text-red-400" : "text-muted-foreground"}`}>
                      {(ep.errorRate * 100).toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Alert Events Feed */}
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-yellow-400" />
            <h3 className="text-sm font-semibold text-foreground">Recent alert events</h3>
          </div>
          <Link href={`/projects/${id}/alerts`} className="text-xs text-primary hover:underline">
            Manage alerts
          </Link>
        </div>
        {eventsLoading ? (
          <div className="p-5 space-y-3">
            {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : !alertEvents?.length ? (
          <div className="p-8 text-center text-sm text-muted-foreground">No alert events yet</div>
        ) : (
          <div className="divide-y divide-border">
            {alertEvents.slice(0, 10).map((event) => (
              <div key={event.id} className="px-5 py-3 flex items-center gap-3">
                <div className={`h-2 w-2 rounded-full shrink-0 ${event.resolved ? "bg-green-400" : "bg-red-400 animate-pulse"}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-foreground font-mono truncate">{event.route}</p>
                  <p className="text-xs text-muted-foreground">
                    {event.metric}: {event.value.toFixed(2)} exceeded {event.threshold}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground whitespace-nowrap">
                  {format(new Date(event.triggeredAt), "HH:mm MMM d")}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
