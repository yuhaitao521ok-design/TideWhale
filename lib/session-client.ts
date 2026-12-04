"use client";

import { useEffect, useState } from "react";

import type { SessionUser } from "@/lib/auth/session";
import {
  canUseAiPicks,
  canAccessConsole,
  canManagePlatform,
  type EffectiveRole,
} from "@/lib/platform-roles";

/**
 * 客户端会话身份（角色 / 会员等级）。
 *
 * 导航角标、账号菜单、AI 选股入口都要判断「是不是 VIP」，
 * 如果各自 `fetch("/api/auth/session")`，一屏会打好几次接口 —— 这里用模块级缓存
 * 把结果共享出去，只请求一次（登录/登出会整页跳转，缓存不需要主动失效）。
 */

export interface SessionIdentity {
  authEnabled: boolean;
  user: SessionUser | null;
  role: EffectiveRole;
  canViewConsole: boolean;
  canManage: boolean;
  /** 够不够「AI 选股」的门槛（VIP 1+ / 管理员） */
  canUseAiPicks: boolean;
}

interface SessionPayload {
  authEnabled?: boolean;
  user?: SessionUser | null;
  platform?: { role?: string; canViewConsole?: boolean; canManage?: boolean } | null;
}

const ANONYMOUS: SessionIdentity = {
  authEnabled: false,
  user: null,
  role: "user",
  canViewConsole: false,
  canManage: false,
  canUseAiPicks: false,
};

function isEffectiveRole(value: unknown): value is EffectiveRole {
  return (
    value === "super_admin" ||
    value === "admin" ||
    value === "vip1" ||
    value === "vip2" ||
    value === "vip3" ||
    value === "user"
  );
}

function toIdentity(payload: SessionPayload | null): SessionIdentity {
  if (!payload?.authEnabled) return ANONYMOUS;
  const role = isEffectiveRole(payload.platform?.role) ? payload.platform.role : "user";
  return {
    authEnabled: true,
    user: payload.user ?? null,
    role,
    canViewConsole: canAccessConsole(role),
    canManage: canManagePlatform(role),
    canUseAiPicks: canUseAiPicks(role),
  };
}

let cached: SessionIdentity | null = null;
let inflight: Promise<SessionIdentity> | null = null;

async function loadIdentity(): Promise<SessionIdentity> {
  if (cached) return cached;
  if (inflight) return inflight;

  inflight = fetch("/api/auth/session", { cache: "no-store" })
    .then((response) => (response.ok ? (response.json() as Promise<SessionPayload>) : null))
    .then((payload) => {
      cached = toIdentity(payload);
      return cached;
    })
    .catch(() => ANONYMOUS)
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

/** 供测试 / 登出后清理（组件里不需要调用） */
export function resetSessionIdentityCache(): void {
  cached = null;
  inflight = null;
}

export function useSessionIdentity(): { identity: SessionIdentity; loaded: boolean } {
  const [identity, setIdentity] = useState<SessionIdentity>(cached ?? ANONYMOUS);
  const [loaded, setLoaded] = useState(Boolean(cached));

  useEffect(() => {
    let cancelled = false;
    void loadIdentity().then((next) => {
      if (cancelled) return;
      setIdentity(next);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return { identity, loaded };
}
