import { NotificationCenter } from "@/components/NotificationCenter";

export default function NotificationsPage() {
  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Gérer vos notifications</h1>
      </div>

      {/* Notifications */}
      <NotificationCenter />
    </div>
  );
}
