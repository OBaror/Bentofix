import React, { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  Check,
  AlertCircle,
  CheckCircle,
  AlertTriangle,
  Trash2,
  Filter,
} from "lucide-react";
import { useNotifications, type Notification } from "@/hooks/useNotifications";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type FilterType = "all" | "unread" | "application" | "document_status" | "quote_accepted" | "maintenance_ticket" | "invitation" | "ticket" | "chat" | "systeme" | "finance";

type FilterDefinition = {
  value: FilterType;
  label: string;
};

const typeConfig: Record<string, { label: string; color: string; icon: React.ReactNode; bgColor: string }> = {
  application: {
    label: "Candidature",
    color: "text-blue-600",
    bgColor: "bg-blue-50",
    icon: <AlertCircle className="h-4 w-4" />,
  },
  document_status: {
    label: "Documents",
    color: "text-amber-600",
    bgColor: "bg-amber-50",
    icon: <AlertTriangle className="h-4 w-4" />,
  },
  quote_accepted: {
    label: "Devis accepté",
    color: "text-green-600",
    bgColor: "bg-green-50",
    icon: <CheckCircle className="h-4 w-4" />,
  },
  maintenance_ticket: {
    label: "Ticket maintenance",
    color: "text-orange-600",
    bgColor: "bg-orange-50",
    icon: <AlertCircle className="h-4 w-4" />,
  },
  finance: {
    label: "Finance",
    color: "text-emerald-700",
    bgColor: "bg-emerald-50",
    icon: <CheckCircle className="h-4 w-4" />,
  },
  invitation: {
    label: "Invitation",
    color: "text-purple-600",
    bgColor: "bg-purple-50",
    icon: <Bell className="h-4 w-4" />,
  },
  ticket: {
    label: "Ticket",
    color: "text-red-600",
    bgColor: "bg-red-50",
    icon: <AlertCircle className="h-4 w-4" />,
  },
  chat: {
    label: "Message",
    color: "text-indigo-600",
    bgColor: "bg-indigo-50",
    icon: <Bell className="h-4 w-4" />,
  },
  systeme: {
    label: "Système",
    color: "text-slate-600",
    bgColor: "bg-slate-50",
    icon: <Bell className="h-4 w-4" />,
  },
};

const filterDefinitions: FilterDefinition[] = [
  { value: "all", label: "Toutes" },
  { value: "unread", label: "Non lues" },
  { value: "maintenance_ticket", label: "Maintenance" },
  { value: "chat", label: "Messages" },
  { value: "finance", label: "Finance" },
  { value: "quote_accepted", label: "Devis" },
  { value: "application", label: "Candidatures" },
  { value: "document_status", label: "Documents" },
  { value: "ticket", label: "Tickets" },
  { value: "invitation", label: "Invitations" },
  { value: "systeme", label: "Système" },
];

export function NotificationCenter() {
  const navigate = useNavigate();
  const {
    notifications,
    loading,
    unreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    deleteAllRead,
  } = useNotifications();

  const [filter, setFilter] = useState<FilterType>("all");

  const filterCounts = useMemo(() => {
    return notifications.reduce<Record<FilterType, number>>((acc, notification) => {
      acc.all += 1;
      if (!notification.is_read) {
        acc.unread += 1;
      }

      if (notification.type in typeConfig) {
        acc[notification.type as Exclude<FilterType, "all" | "unread">] += 1;
      } else {
        acc.systeme += 1;
      }

      return acc;
    }, {
      all: 0,
      unread: 0,
      application: 0,
      document_status: 0,
      quote_accepted: 0,
      maintenance_ticket: 0,
      invitation: 0,
      ticket: 0,
      chat: 0,
      systeme: 0,
      finance: 0,
    });
  }, [notifications]);

  const visibleFilters = useMemo(
    () => filterDefinitions.filter((item) => item.value === "all" || filterCounts[item.value] > 0),
    [filterCounts],
  );

  const filteredNotifications = useMemo(() => {
    switch (filter) {
      case "unread":
        return notifications.filter((n) => !n.is_read);
      case "application":
      case "document_status":
      case "quote_accepted":
      case "maintenance_ticket":
      case "invitation":
      case "ticket":
      case "chat":
      case "systeme":
      case "finance":
        return notifications.filter((n) => n.type === filter);
      default:
        return notifications;
    }
  }, [notifications, filter]);

  const handleNotificationClick = useCallback(
    async (notification: Notification) => {
      if (!notification.is_read) {
        await markAsRead(notification.id);
      }
      if (notification.link) {
        navigate(notification.link);
      }
    },
    [markAsRead, navigate]
  );

  const getTypeConfig = (type: string) => {
    return typeConfig[type] || typeConfig.systeme;
  };

  const activeFilterLabel = visibleFilters.find((item) => item.value === filter)?.label ?? "Toutes";

  const formatDate = (isoDate: string) => {
    const date = new Date(isoDate);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "À l'instant";
    if (diffMins < 60) return `Il y a ${diffMins} min`;
    if (diffHours < 24) return `Il y a ${diffHours} h`;
    if (diffDays < 7) return `Il y a ${diffDays} j`;

    return date.toLocaleDateString("fr-FR", {
      month: "short",
      day: "numeric",
      year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
    });
  };

  if (loading) {
    return (
      <div className="space-y-4 p-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">Notifications</h1>
        </div>
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Notifications</h1>
          <p className="mt-1 text-sm text-slate-600">
            {unreadCount > 0 ? (
              <>
                Vous avez <span className="font-semibold">{unreadCount}</span> notification
                {unreadCount > 1 ? "s" : ""} non lue{unreadCount > 1 ? "s" : ""}
              </>
            ) : (
              "Vous êtes à jour ✓"
            )}
          </p>
        </div>
        <div className="flex gap-2">
          {unreadCount > 0 && (
            <Button
              onClick={markAllAsRead}
              variant="outline"
              size="sm"
              className="gap-2"
            >
              <Check className="h-4 w-4" />
              Tout marquer comme lu
            </Button>
          )}
        </div>
      </div>

      {/* Filter */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
          <Filter className="h-4 w-4" />
          <span>Filtrer par type</span>
          <Badge variant="secondary" className="rounded-full px-2.5 py-0.5 text-xs font-semibold">
            {activeFilterLabel} · {filteredNotifications.length}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          {visibleFilters.map((item) => {
            const isActive = item.value === filter;
            return (
              <Button
                key={item.value}
                type="button"
                variant={isActive ? "default" : "outline"}
                size="sm"
                onClick={() => setFilter(item.value)}
                className={isActive ? "rounded-full" : "rounded-full border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}
              >
                {item.label}
                <span className="ml-2 rounded-full bg-black/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-current">
                  {filterCounts[item.value]}
                </span>
              </Button>
            );
          })}
        </div>
        {notifications.some((n) => n.is_read) && (
          <Button
            onClick={deleteAllRead}
            variant="ghost"
            size="sm"
            className="gap-2 text-slate-600 hover:text-red-600"
          >
            <Trash2 className="h-4 w-4" />
            Supprimer lues
          </Button>
        )}
      </div>

      {/* Notifications List */}
      {filteredNotifications.length === 0 ? (
        <Card className="border-slate-200 bg-gradient-to-br from-slate-50 to-blue-50 p-12 text-center">
          <div className="flex justify-center">
            <div className="rounded-full bg-blue-100 p-3">
              <Bell className="h-6 w-6 text-blue-600" />
            </div>
          </div>
          <h3 className="mt-4 text-lg font-semibold text-slate-900">
            {filter === "unread" ? "Pas de notification non lue" : `Aucune notification pour ${activeFilterLabel.toLowerCase()}`}
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            {filter === "unread"
              ? "Vous avez lu toutes vos notifications"
              : "Aucun élément ne correspond à ce filtre pour le moment"}
          </p>
        </Card>
      ) : (
        <div className="grid gap-3">
          {filteredNotifications.map((notification) => {
            const config = getTypeConfig(notification.type);
            return (
              <Card
                key={notification.id}
                className={`group cursor-pointer border-l-4 transition-all hover:shadow-lg ${
                  notification.is_read
                    ? "border-slate-100 bg-slate-50 hover:bg-slate-100"
                    : "border-l-blue-500 border-slate-100 bg-white shadow-sm hover:shadow-md"
                }`}
                onClick={() => handleNotificationClick(notification)}
              >
                <div className="flex items-start gap-4 p-4">
                  {/* Icon */}
                  <div className={`mt-1 rounded-lg p-2.5 ${config.bgColor}`}>
                    <div className={config.color}>{config.icon}</div>
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-slate-900">{notification.title}</h3>
                      <Badge variant="outline" className="text-xs">
                        {config.label}
                      </Badge>
                      {!notification.is_read && (
                        <div className="h-2 w-2 rounded-full bg-blue-500" />
                      )}
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{notification.message}</p>
                    {notification.content && (
                      <p className="mt-2 text-xs text-slate-500 italic">{notification.content}</p>
                    )}
                    <p className="mt-3 text-xs text-slate-500">
                      {formatDate(notification.created_at)}
                    </p>
                  </div>

                  {/* Actions */}
                  <div className="flex gap-2 opacity-0 transition-opacity group-hover:opacity-100">
                    {!notification.is_read && (
                      <Button
                        onClick={(e) => {
                          e.stopPropagation();
                          markAsRead(notification.id);
                        }}
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0"
                        title="Marquer comme lu"
                      >
                        <Check className="h-4 w-4" />
                      </Button>
                    )}
                    <Button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteNotification(notification.id);
                      }}
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0 text-slate-400 hover:text-red-600"
                      title="Supprimer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
