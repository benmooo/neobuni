import { Button } from "@neobuni/ui/components/button";
import { Card, CardContent } from "@neobuni/ui/components/card";
import { Switch } from "@neobuni/ui/components/switch";
import { type Theme, useTheme } from "@neobuni/ui/components/theme-provider";
import { cn } from "@neobuni/ui/lib/utils";
import { useChatDisplayPreferences } from "@/components/chat/chat-display-preferences";
import { FieldHint, Section } from "@/features/settings/shared";

const THEMES: { key: Theme; label: string; description: string }[] = [
  {
    key: "neutral",
    label: "默认",
    description: "中性、克制、最接近系统默认。",
  },
  {
    key: "blossom",
    label: "樱花",
    description: "更柔和，适合轻一点的阅读氛围。",
  },
  {
    key: "lavender",
    label: "薰衣草",
    description: "偏冷静，适合更安静的界面语气。",
  },
  { key: "peach", label: "蜜桃", description: "更轻暖，但保持低饱和。" },
  { key: "matcha", label: "抹茶", description: "带一点自然感，但仍保持克制。" },
  { key: "midnight", label: "深夜", description: "更适合夜间使用。" },
];

function ThemeSection() {
  const { theme, dark, setTheme, setDark } = useTheme();

  return (
    <Section description="选择主题色与深色模式" title="外观">
      <div className="grid grid-cols-3 gap-3">
        {THEMES.map(({ key, label, description }) => (
          <Button
            className="h-auto min-h-20 flex-col items-start gap-1 px-3 py-3 text-left"
            key={key}
            onClick={() => setTheme(key)}
            type="button"
            variant={theme === key ? "default" : "outline"}
          >
            <span>{label}</span>
            <span className={cn("whitespace-normal text-[11px]", theme === key ? "text-primary-foreground/80" : "text-muted-foreground")}>{description}</span>
          </Button>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <label className="text-muted-foreground text-xs">深色模式</label>
        <Switch checked={dark} onCheckedChange={setDark} />
      </div>
    </Section>
  );
}

function ChatDisplaySection() {
  const { showThinking, setShowThinking } = useChatDisplayPreferences();

  return (
    <Section description="控制聊天页里推理过程和工具过程的展示方式。" title="聊天展示">
      <Card size="sm">
        <CardContent className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-medium text-foreground text-sm">显示思考过程</div>
            <div className="mt-1 text-muted-foreground text-xs">关闭时只保留“正在思考”的状态文案；开启后 assistant 消息会显示折叠的 thinking block。</div>
          </div>
          <Switch checked={showThinking} onCheckedChange={setShowThinking} />
        </CardContent>
      </Card>

      <FieldHint>这是当前设备的本地显示偏好，不会影响模型行为，也不会同步到其他设备。</FieldHint>
    </Section>
  );
}

export { ChatDisplaySection, ThemeSection };
