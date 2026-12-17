import { Button } from "@neobuni/ui/components/button";
import { Card, CardContent } from "@neobuni/ui/components/card";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { PageHeader } from "@/components/PageHeader";
import { ProfileTimezoneSection } from "@/features/settings/account-sections";
import { BuniIdentitySection, UserProfileSection } from "@/features/settings/agent-sections";
import { ChatDisplaySection, ThemeSection } from "@/features/settings/appearance-sections";
import { DiscordSection } from "@/features/settings/discord-section";
import { FeishuSection } from "@/features/settings/feishu-section";
import { ChatProviderSection, MemoryEmbeddingSection, MemoryReasoningSection, WebSearchSection } from "@/features/settings/provider-sections";
import { QqSection } from "@/features/settings/qq-section";
import { FieldHint, Section, SectionGroup } from "@/features/settings/shared";
import { SoulSection } from "@/features/settings/soul-section";
import { TelegramSection } from "@/features/settings/telegram-section";
import { StudySettingsSection } from "@/features/study/study-settings-section";
import { authClient } from "@/lib/auth-client";

export const Route = createFileRoute("/_app/settings/")({
  component: SettingsPage,
});

type SettingsCategoryKey = "account" | "appearance" | "buni" | "profile" | "models" | "study" | "integrations";

const SETTINGS_CATEGORIES: Array<{
  key: SettingsCategoryKey;
  label: string;
  description: string;
}> = [
  { key: "account", label: "账号", description: "登录态、Profile 和时区" },
  { key: "appearance", label: "外观", description: "主题和聊天展示" },
  { key: "buni", label: "Buni", description: "形象、灵魂、互动风格" },
  { key: "profile", label: "你的资料", description: "长期上下文资料" },
  {
    key: "models",
    label: "模型与记忆",
    description: "主模型、Embedding、Reasoning",
  },
  {
    key: "study",
    label: "学习",
    description: "学习节奏与主动提醒",
  },
  {
    key: "integrations",
    label: "集成",
    description: "Discord、Telegram、Feishu、QQ 等外部通道",
  },
];

function SettingsPage() {
  const navigate = useNavigate();
  const session = authClient.useSession();
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryKey>("account");

  const handleSignOut = async () => {
    const result = await authClient.signOut();

    if (result.error) {
      return;
    }

    await navigate({ to: "/" });
  };

  return (
    <div className="flex h-screen flex-col">
      <PageHeader title="设置" />
      <div className="flex-1 overflow-y-auto p-4">
        <div className="flex flex-col gap-6">
          <Section description="一次只打开一个设置域，减少表单噪音。" title="设置导航">
            <div className="flex flex-wrap gap-2">
              {SETTINGS_CATEGORIES.map((category) => (
                <Button
                  className="rounded-xl"
                  key={category.key}
                  onClick={() => setActiveCategory(category.key)}
                  type="button"
                  variant={activeCategory === category.key ? "default" : "outline"}
                >
                  {category.label}
                </Button>
              ))}
            </div>
            <FieldHint>{SETTINGS_CATEGORIES.find((category) => category.key === activeCategory)?.description}</FieldHint>
          </Section>

          {activeCategory === "account" && (
            <SectionGroup description="当前登录用户与 active profile。" title="账号">
              <Section description="Buni 的 profile 隔离和设置读写都绑定到当前登录态。" title="会话">
                <Card size="sm">
                  <CardContent className="text-sm">
                    <p className="font-medium text-foreground">{session.data?.user.email ?? "加载中…"}</p>
                    <p className="mt-1 text-muted-foreground text-xs">当前 Profile: {session.data?.session.activeProfileId ?? "未分配"}</p>
                  </CardContent>
                </Card>
                <Button className="self-end rounded-xl" disabled={session.isPending} onClick={handleSignOut} variant="outline">
                  退出登录
                </Button>
              </Section>
              <ProfileTimezoneSection />
            </SectionGroup>
          )}

          {activeCategory === "appearance" && (
            <SectionGroup description="视觉主题和阅读模式。" title="外观">
              <ThemeSection />
              <ChatDisplaySection />
            </SectionGroup>
          )}

          {activeCategory === "buni" && (
            <SectionGroup description="管理 Buni 的名字、灵魂投影，以及默认互动方式。" title="Buni">
              <BuniIdentitySection />
              <SoulSection />
            </SectionGroup>
          )}

          {activeCategory === "profile" && (
            <SectionGroup description="帮助 Buni 以更稳定的长期上下文理解你。" title="你的资料">
              <UserProfileSection />
            </SectionGroup>
          )}

          {activeCategory === "models" && (
            <SectionGroup description="聊天主链、记忆与联网检索的 provider 设置。" title="模型与记忆">
              <ChatProviderSection />
              <MemoryEmbeddingSection />
              <MemoryReasoningSection />
              <WebSearchSection />
            </SectionGroup>
          )}

          {activeCategory === "study" && (
            <SectionGroup description="学习节奏、休息日、静默时段和提醒渠道。" title="学习">
              <StudySettingsSection />
            </SectionGroup>
          )}

          {activeCategory === "integrations" && (
            <SectionGroup description="外部发送通道和目标地址管理。" title="集成">
              <DiscordSection />
              <TelegramSection />
              <FeishuSection />
              <QqSection />
            </SectionGroup>
          )}
        </div>
      </div>
    </div>
  );
}
