import type { Component } from "vue";
import {
  IconBookmark,
  IconInbox,
  IconListCheck,
  IconMovie,
  IconPhoto,
  IconPhotoSearch,
  IconSettings,
  IconSparkles,
} from "@tabler/icons-vue";
import type { NavTab } from "./types";

export interface AvatarStudioNavItem {
  id: NavTab;
  label: string;
  icon: Component;
}

export interface AvatarStudioNavBadge {
  count?: number;
  warn?: boolean;
}

export const avatarStudioNavItems: AvatarStudioNavItem[] = [
  { id: "library", label: "人物库", icon: IconPhoto },
  { id: "create", label: "文生图工坊", icon: IconSparkles },
  { id: "storyboard", label: "视频流水线", icon: IconMovie },
  { id: "imagePrompt", label: "图析提示词", icon: IconPhotoSearch },
  { id: "inbox", label: "候选收件箱", icon: IconInbox },
  { id: "recipes", label: "配方库", icon: IconBookmark },
  { id: "queue", label: "队列与历史", icon: IconListCheck },
  { id: "settings", label: "工作台设置", icon: IconSettings },
];
