import { useState } from "react";
import { useParams, Link } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  useGetProject,
  useListAlerts,
  useCreateAlert,
  useUpdateAlert,
  useDeleteAlert,
  getListAlertsQueryKey,
  getGetProjectQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, Plus, Trash2, Loader2, ArrowLeft, Bell, BellOff, ToggleLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  metric: z.enum(["p99_latency", "p95_latency", "error_rate", "request_count"]),
  threshold: z.coerce.number().min(0, "Must be >= 0"),
  route: z.string().optional(),
  webhookUrl: z.string().url("Must be a valid URL").optional().or(z.literal("")),
});
type FormData = z.infer<typeof schema>;

const METRIC_LABELS: Record<string, string> = {
  p99_latency: "P99 Latency (ms)",
  p95_latency: "P95 Latency (ms)",
  error_rate: "Error Rate (0-1, e.g. 0.1 = 10%)",
  request_count: "Request Count",
};

export function ProjectAlerts() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { data: project } = useGetProject(id, {
    query: { enabled: !!id, queryKey: getGetProjectQueryKey(id) },
  });
  const { data: alerts, isLoading } = useListAlerts(id, {
    query: { enabled: !!id, queryKey: getListAlertsQueryKey(id) },
  });

  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { metric: "p99_latency" },
  });

  const createMutation = useCreateAlert({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListAlertsQueryKey(id) });
        toast({ title: "Alert created" });
        reset();
        setOpen(false);
      },
      onError: () => toast({ title: "Failed to create alert", variant: "destructive" }),
    },
  });

  const updateMutation = useUpdateAlert({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListAlertsQueryKey(id) });
        toast({ title: "Alert updated" });
      },
      onError: () => toast({ title: "Failed to update alert", variant: "destructive" }),
    },
  });

  const deleteMutation = useDeleteAlert({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListAlertsQueryKey(id) });
        toast({ title: "Alert deleted" });
        setDeletingId(null);
      },
      onError: () => toast({ title: "Failed to delete alert", variant: "destructive" }),
    },
  });

  const onSubmit = (data: FormData) => {
    createMutation.mutate({
      id,
      data: {
        name: data.name,
        metric: data.metric,
        threshold: data.threshold,
        route: data.route || null,
        webhookUrl: data.webhookUrl || null,
        enabled: true,
      },
    });
  };

  const toggleEnabled = (alertId: string, enabled: boolean) => {
    const alert = alerts?.find((a) => a.id === alertId);
    if (!alert) return;
    updateMutation.mutate({
      id,
      alertId,
      data: {
        name: alert.name,
        metric: alert.metric,
        threshold: alert.threshold,
        enabled,
      },
    });
  };

  return (
    <div className="space-y-8">
      <div>
        <Link href={`/projects/${id}`} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-3 w-fit">
          <ArrowLeft className="h-3.5 w-3.5" /> {project?.name ?? "Project"}
        </Link>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Alerts</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Get notified when thresholds are breached
            </p>
          </div>

          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button data-testid="button-create-alert">
                <Plus className="mr-2 h-4 w-4" /> New alert
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-card border-border">
              <DialogHeader>
                <DialogTitle>Create alert rule</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 mt-2">
                <div className="space-y-2">
                  <Label>Alert name</Label>
                  <Input placeholder="P99 > 500ms" {...register("name")} className="bg-background" />
                  {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
                </div>

                <div className="space-y-2">
                  <Label>Metric</Label>
                  <Select
                    value={watch("metric")}
                    onValueChange={(v) => setValue("metric", v as any)}
                  >
                    <SelectTrigger className="bg-background">
                      <SelectValue placeholder="Select metric" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="p99_latency">P99 Latency</SelectItem>
                      <SelectItem value="p95_latency">P95 Latency</SelectItem>
                      <SelectItem value="error_rate">Error Rate</SelectItem>
                      <SelectItem value="request_count">Request Count</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Threshold — {METRIC_LABELS[watch("metric")]}</Label>
                  <Input
                    type="number"
                    step="any"
                    placeholder={watch("metric") === "error_rate" ? "0.1" : "500"}
                    {...register("threshold")}
                    className="bg-background"
                  />
                  {errors.threshold && <p className="text-xs text-destructive">{errors.threshold.message}</p>}
                </div>

                <div className="space-y-2">
                  <Label>Route filter (optional)</Label>
                  <Input placeholder="/api/users (leave empty for all routes)" {...register("route")} className="bg-background" />
                </div>

                <div className="space-y-2">
                  <Label>Webhook URL (optional)</Label>
                  <Input placeholder="https://hooks.slack.com/..." {...register("webhookUrl")} className="bg-background" />
                  {errors.webhookUrl && <p className="text-xs text-destructive">{errors.webhookUrl.message}</p>}
                </div>

                <DialogFooter>
                  <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={createMutation.isPending}>
                    {createMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating...</> : "Create"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
        </div>
      ) : !alerts?.length ? (
        <div className="rounded-lg border border-dashed border-border bg-card/50 flex flex-col items-center justify-center py-20 text-center">
          <Bell className="h-10 w-10 text-muted-foreground/50 mb-3" />
          <p className="font-medium text-muted-foreground">No alerts configured</p>
          <p className="text-sm text-muted-foreground/70 mt-1">Create an alert to get notified when things go wrong</p>
        </div>
      ) : (
        <div className="space-y-4">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className="rounded-lg border border-border bg-card p-5 flex items-center gap-4"
              data-testid={`card-alert-${alert.id}`}
            >
              <div className={`rounded-md p-2 shrink-0 ${alert.enabled ? "bg-yellow-400/10" : "bg-muted/30"}`}>
                {alert.enabled ? (
                  <Bell className="h-5 w-5 text-yellow-400" />
                ) : (
                  <BellOff className="h-5 w-5 text-muted-foreground" />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-foreground">{alert.name}</span>
                  <Badge variant={alert.enabled ? "default" : "secondary"} className="text-xs">
                    {alert.enabled ? "Active" : "Disabled"}
                  </Badge>
                  <Badge variant="outline" className="text-xs font-mono">
                    {alert.metric}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Threshold: <span className="text-foreground font-mono">{alert.threshold}</span>
                  {alert.route && <> · Route: <span className="font-mono">{alert.route}</span></>}
                  {alert.webhookUrl && <> · Webhook configured</>}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <Switch
                  checked={alert.enabled}
                  onCheckedChange={(checked) => toggleEnabled(alert.id, checked)}
                  data-testid={`toggle-alert-${alert.id}`}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground hover:text-destructive"
                  disabled={deleteMutation.isPending && deletingId === alert.id}
                  onClick={() => {
                    if (window.confirm(`Delete alert "${alert.name}"?`)) {
                      setDeletingId(alert.id);
                      deleteMutation.mutate({ id, alertId: alert.id });
                    }
                  }}
                >
                  {deleteMutation.isPending && deletingId === alert.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
