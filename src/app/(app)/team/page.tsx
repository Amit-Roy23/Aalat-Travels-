"use client";
import { PageHeader } from "@/components/ui";
import { TeamManager } from "@/components/team-manager";

export default function TeamPage() {
  return (
    <div className="animate-fade-up">
      <PageHeader title="Team" subtitle="Users and their logins — also under Settings → Users & logins." />
      <TeamManager />
    </div>
  );
}
