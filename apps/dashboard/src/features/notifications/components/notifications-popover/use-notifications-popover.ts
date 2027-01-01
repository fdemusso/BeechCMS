// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { rpc } from "@/lib/rpc"
import { Bell, InfoCircle as Info, CheckCircle, AlertTriangle, XCircle } from '@/components/icons'
import type { Notification, NotificationFilter } from "./types"

const NOTIFICATION_ICONS: Record<string, any> = {
  info: Info,
  success: CheckCircle,
  warning: AlertTriangle,
  error: XCircle
}

export function useNotificationsPopover() {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<NotificationFilter>("all")

  const { data: rawNotifications = [], isLoading } = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => {
      const response = await rpc.api.content.notifications.$get()
      return response.json()
    },
    refetchInterval: 5 * 60 * 1000, // 5 minuti
    staleTime: 60 * 1000, // 1 minuto
    refetchOnWindowFocus: true
  })

  // Mapping backend -> frontend interface
  const notifications: Notification[] = rawNotifications.map(n => ({
    id: n.id,
    title: n.title,
    description: n.message,
    icon: NOTIFICATION_ICONS[n.type] || Bell,
    isNew: !n.isRead,
    createdAt: new Date(n.createdAt * 1000)
  }))

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => {
      await rpc.api.content.notifications[":id"].read.$patch({ param: { id } })
    },
    // A 404 means another session already removed it; refetch so the stale row disappears.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] })
    }
  })

  const markUnreadMutation = useMutation({
    mutationFn: async (id: string) => {
      await rpc.api.content.notifications[":id"].unread.$patch({ param: { id } })
    },
    // A 404 means another session already removed it; refetch so the stale row disappears.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] })
    }
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await rpc.api.content.notifications[":id"].$delete({ param: { id } })
    },
    // A 404 means another session already removed it; refetch so the stale row disappears.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] })
    }
  })

  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      await rpc.api.content.notifications["mark-all-read"].$post()
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] })
    }
  })

  const filteredNotifications =
    filter === "new"
      ? notifications.filter((notification) => notification.isNew)
      : notifications

  const handleMarkSeen = (id: string) => {
    markReadMutation.mutate(id)
  }

  const handleMarkUnseen = (id: string) => {
    markUnreadMutation.mutate(id)
  }

  const handleDelete = (id: string) => {
    deleteMutation.mutate(id)
  }

  const hasUnreadNotifications = notifications.some((notification) => notification.isNew)
  const unreadCount = notifications.filter((notification) => notification.isNew).length

  return {
    notifications: filteredNotifications,
    /** Whether any notification exists, regardless of the active filter (so the popover does not resize on filter change). */
    hasNotifications: notifications.length > 0,
    isLoading,
    filter,
    setFilter,
    hasUnreadNotifications,
    unreadCount,
    handleMarkSeen,
    handleMarkUnseen,
    handleDelete,
    handleMarkAllRead: () => markAllReadMutation.mutate()
  }
}
