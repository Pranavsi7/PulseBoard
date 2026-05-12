import { useGetDashboardOverview, useListProjects } from "@workspace/api-client-react";
import { Activity, FolderOpen, TrendingUp, AlertTriangle, BarChart2, ArrowRight } from "lucide-react";
import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";

function StatCard({
  label,
  value,
  icon: Icon,
  color = "text-primary",
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  color?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-5 flex items-start gap-4">
      <div className={`mt-1 rounded-md bg-primary/10 p-2 ${color}`}>
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-bold tracking-tight text-foreground">{value}</p>
      </div>
    </div>
  );
}

export function Dashboard() {
  const { data: overview, isLoading: overviewLoading } = useGetDashboardOverview();
  const { data: projects, isLoading: projectsLoading } = useListProjects();

  if (overviewLoading || projectsLoading) {
    return (
      <div className="space-y-6">
        <div>
          <Skeleton className="h-8 w-48" />
          <Skeleton className="mt-2 h-4 w-72" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-28 rounded-lg" />)}
        </div>
        <Skeleton className="h-64 rounded-lg" />
      </div>
    );
  }

  const errorRatePct = ((overview?.avgErrorRate24h ?? 0) * 100).toFixed(2);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          System-wide health across all monitored projects
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Projects"
          value={overview?.totalProjects ?? 0}
          icon={FolderOpen}
        />
        <StatCard
          label="Requests (24h)"
          value={(overview?.totalRequests24h ?? 0).toLocaleString()}
          icon={Activity}
          color="text-green-400"
        />
        <StatCard
          label="Avg Error Rate (24h)"
          value={`${errorRatePct}%`}
          icon={AlertTriangle}
          color={parseFloat(errorRatePct) > 5 ? "text-red-400" : "text-yellow-400"}
        />
        <StatCard
          label="Alerts Fired (24h)"
          value={overview?.alertsFired24h ?? 0}
          icon={BarChart2}
          color="text-violet-400"
        />
      </div>

      {/* Most Active Project */}
      {overview?.topProject && (
        <div className="rounded-lg border border-border bg-card p-5">
          <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
            <TrendingUp className="h-4 w-4 text-primary" />
            Highest traffic project (24h)
          </div>
          <p className="text-lg font-semibold text-foreground">{overview.topProject}</p>
        </div>
      )}

      {/* Project Grid */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-foreground">Projects</h2>
          <Link href="/projects" className="text-sm text-primary hover:underline flex items-center gap-1">
            View all <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        {(!projects || projects.length === 0) ? (
          <div className="rounded-lg border border-dashed border-border bg-card/50 flex flex-col items-center justify-center py-16 text-center">
            <FolderOpen className="h-10 w-10 text-muted-foreground/50 mb-3" />
            <p className="text-muted-foreground font-medium">No projects yet</p>
            <p className="text-sm text-muted-foreground/70 mt-1">Create your first project to start collecting metrics</p>
            <Link href="/projects">
              <button className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors">
                Create project
              </button>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.slice(0, 6).map((project) => (
              <Link key={project.id} href={`/projects/${project.id}`}>
                <div
                  className="rounded-lg border border-border bg-card p-5 hover:border-primary/50 hover:bg-card/80 transition-all cursor-pointer group"
                  data-testid={`card-project-${project.id}`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2">
                      <div className="rounded-md bg-primary/10 p-2">
                        <Activity className="h-4 w-4 text-primary" />
                      </div>
                      <div>
                        <p className="font-medium text-foreground group-hover:text-primary transition-colors">
                          {project.name}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {new Date(project.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                  </div>
                  {project.description && (
                    <p className="mt-3 text-sm text-muted-foreground line-clamp-2">
                      {project.description}
                    </p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
