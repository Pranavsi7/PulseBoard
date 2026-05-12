import { useGetMe } from "@workspace/api-client-react";
import { useAuth } from "@/lib/auth";
import { LogOut, User, Mail, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

export function Settings() {
  const { data: user, isLoading } = useGetMe();
  const { logout } = useAuth();

  return (
    <div className="space-y-8 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your account</p>
      </div>

      {/* Profile Card */}
      <div className="rounded-lg border border-border bg-card p-6 space-y-5">
        <h2 className="text-base font-semibold text-foreground">Profile</h2>

        {isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-6 w-64" />
          </div>
        ) : user ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 text-sm">
              <div className="rounded-md bg-primary/10 p-2">
                <User className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Name</p>
                <p className="font-medium text-foreground">{user.name}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 text-sm">
              <div className="rounded-md bg-primary/10 p-2">
                <Mail className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Email</p>
                <p className="font-medium text-foreground">{user.email}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 text-sm">
              <div className="rounded-md bg-primary/10 p-2">
                <Shield className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Role</p>
                <Badge variant="outline" className="mt-0.5 capitalize">{user.role}</Badge>
              </div>
            </div>

            <div className="flex items-center gap-3 text-sm">
              <div className="rounded-md bg-primary/10 p-2">
                <User className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Member since</p>
                <p className="font-medium text-foreground">
                  {new Date(user.createdAt).toLocaleDateString("en-US", {
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Danger Zone */}
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-6 space-y-4">
        <h2 className="text-base font-semibold text-foreground">Sign out</h2>
        <p className="text-sm text-muted-foreground">
          You will be redirected to the login page.
        </p>
        <Button
          variant="destructive"
          onClick={logout}
          data-testid="button-logout"
          className="flex items-center gap-2"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </Button>
      </div>
    </div>
  );
}
