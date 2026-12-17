import type { agentConfigSchema } from "@neobuni/contracts";
import { Button } from "@neobuni/ui/components/button";
import { Card, CardContent } from "@neobuni/ui/components/card";
import { Input } from "@neobuni/ui/components/input";
import { Textarea } from "@neobuni/ui/components/textarea";
import { useForm } from "@tanstack/react-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";
import { useRef, useState } from "react";

import { BuniAvatar } from "@/components/chat/BuniAvatar";
import { FormFieldBlock } from "@/components/form/FormFieldBlock";
import { FieldHint, Section, useFormMutation } from "@/features/settings/shared";
import { api } from "@/lib/api";
import { fieldError, schemaValidation } from "@/lib/form";

type AgentConfig = typeof agentConfigSchema.Type;

const fetchAgentConfig = () => api.config.agent.get();

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const estimateDataUriBytes = (value: string) => {
  const [, payload = ""] = value.split(",", 2);
  return Math.floor((payload.length * 3) / 4);
};

const readFileAsDataUrl = async (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败。"));
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("读取图片失败。")));
    reader.readAsDataURL(file);
  });

const loadImage = async (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片加载失败。"));
    image.src = src;
  });

const compressAvatarFile = async (file: File) => {
  if (!file.type.startsWith("image/")) {
    throw new Error("只支持图片文件。");
  }

  const sourceDataUrl = await readFileAsDataUrl(file);
  const image = await loadImage(sourceDataUrl);
  const maxEdge = 384;
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("浏览器当前无法处理图片。");
  }

  context.drawImage(image, 0, 0, width, height);

  const compressedDataUrl = canvas.toDataURL("image/webp", 0.86);

  if (estimateDataUriBytes(compressedDataUrl) > 350_000) {
    throw new Error("图片太大，请换一张更小的图片。");
  }

  return compressedDataUrl;
};

const buniIdentityFormSchema = Schema.Struct({
  aiName: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  avatarUri: Schema.Trim.check(Schema.isMaxLength(1_000_000)).check(
    Schema.makeFilter((value) =>
      value.length === 0 || value.startsWith("data:image/") || isHttpUrl(value) ? undefined : "头像需要为空、图片链接，或本地上传后生成的图片数据。"
    )
  ),
});

const userProfileFormSchema = Schema.Struct({
  userName: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  userPersona: Schema.Trim.check(Schema.isMaxLength(6000)),
});

type BuniIdentityFormValue = typeof buniIdentityFormSchema.Type;
type UserProfileFormValue = typeof userProfileFormSchema.Type;

function BuniIdentitySection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: ["agent-config"],
    queryFn: fetchAgentConfig,
  });

  if (isLoading || !config) {
    return (
      <Section description="名字和头像都属于视觉身份层，不进入 soul runtime。" title="Buni 形象">
        <Card size="sm">
          <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
        </Card>
      </Section>
    );
  }

  return (
    <BuniIdentityForm
      config={config}
      key={config.id}
      onSaved={() => {
        queryClient.invalidateQueries({ queryKey: ["agent-config"] });
      }}
    />
  );
}

function BuniIdentityForm({ config, onSaved }: { config: AgentConfig; onSaved: () => void }) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarLinkInput, setAvatarLinkInput] = useState(config.avatarUri?.startsWith("http") ? config.avatarUri : "");
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [isProcessingAvatar, setIsProcessingAvatar] = useState(false);
  const { onSubmit, submitError } = useFormMutation({
    mutationFn: async (value: BuniIdentityFormValue) => {
      await api.config.agent.update({
        aiName: value.aiName,
        avatarUri: value.avatarUri,
        userName: config.userName,
        userPersona: config.userPersona,
      });
    },
    onSuccess: onSaved,
  });

  const form = useForm({
    defaultValues: {
      aiName: config.aiName ?? "Buni",
      avatarUri: config.avatarUri ?? "",
    },
    ...schemaValidation(buniIdentityFormSchema),
    onSubmit,
  });

  const handleAvatarFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    setIsProcessingAvatar(true);
    setAvatarError(null);

    try {
      const compressedAvatarUri = await compressAvatarFile(file);
      form.setFieldValue("avatarUri", compressedAvatarUri);
      setAvatarLinkInput("");
    } catch (error) {
      setAvatarError(error instanceof Error ? error.message : "处理头像失败，请换一张图重试。");
    } finally {
      setIsProcessingAvatar(false);
      event.target.value = "";
    }
  };

  const applyAvatarLink = () => {
    const normalizedLink = avatarLinkInput.trim();

    if (normalizedLink.length === 0) {
      form.setFieldValue("avatarUri", "");
      setAvatarError(null);
      return;
    }

    if (!isHttpUrl(normalizedLink)) {
      setAvatarError("请填写可直接访问的图片链接。");
      return;
    }

    setAvatarLinkInput(normalizedLink);
    form.setFieldValue("avatarUri", normalizedLink);
    setAvatarError(null);
  };

  const resetAvatar = () => {
    form.setFieldValue("avatarUri", "");
    setAvatarLinkInput("");
    setAvatarError(null);
  };

  return (
    <Section description="名字和头像都属于视觉身份层，不进入 soul runtime。" title="Buni 形象">
      <Card size="sm">
        <CardContent className="flex items-center gap-4">
          <BuniAvatar aiName={form.state.values.aiName} avatarUri={form.state.values.avatarUri} fallbackClassName="text-sm" size="lg" />
          <div className="min-w-0 flex-1">
            <div className="font-medium text-foreground text-sm">头像预览</div>
            <div className="mt-1 text-muted-foreground text-xs">未设置时会回退到默认头像。上传图片会在本地压缩后再保存。</div>
          </div>
        </CardContent>
      </Card>

      <input
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(event) => void handleAvatarFileChange(event)}
        ref={fileInputRef}
        type="file"
      />

      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field name="aiName">
          {(field) => (
            <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label="名字">
              <Input onBlur={field.handleBlur} onChange={(event) => field.handleChange(event.target.value)} placeholder="Buni" value={field.state.value} />
            </FormFieldBlock>
          )}
        </form.Field>

        <div className="flex flex-wrap gap-2">
          <Button disabled={isProcessingAvatar} onClick={() => fileInputRef.current?.click()} type="button" variant="outline">
            {isProcessingAvatar ? "处理图片中…" : "选择本地图片"}
          </Button>
          <Button disabled={isProcessingAvatar} onClick={resetAvatar} type="button" variant="outline">
            重置头像
          </Button>
        </div>

        <form.Field name="avatarUri">
          {(field) => (
            <FormFieldBlock
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              hint="支持 `png`、`jpg`、`webp`，也支持直接粘贴远程图片链接。"
              label="图片链接"
            >
              <div className="flex flex-col gap-2 md:flex-row">
                <Input
                  onBlur={field.handleBlur}
                  onChange={(event) => setAvatarLinkInput(event.target.value)}
                  placeholder="https://example.com/buni-avatar.webp"
                  value={avatarLinkInput}
                />
                <Button onClick={applyAvatarLink} type="button" variant="outline">
                  使用链接
                </Button>
              </div>
            </FormFieldBlock>
          )}
        </form.Field>

        {avatarError ? <FieldHint tone="destructive">{avatarError}</FieldHint> : null}
        {submitError ? <FieldHint tone="destructive">{submitError}</FieldHint> : null}

        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
          {([canSubmit, isSubmitting]) => (
            <Button className="self-end" disabled={!canSubmit} size="sm" type="submit">
              {isSubmitting ? "保存中…" : "保存"}
            </Button>
          )}
        </form.Subscribe>
      </form>
    </Section>
  );
}

function UserProfileSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: ["agent-config"],
    queryFn: fetchAgentConfig,
  });

  if (isLoading || !config) {
    return (
      <Section description="这些信息会进入长期上下文，帮助 Buni 更稳定地理解你。" title="你的资料">
        <Card size="sm">
          <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
        </Card>
      </Section>
    );
  }

  return (
    <UserProfileForm
      config={config}
      key={config.id}
      onSaved={() => {
        queryClient.invalidateQueries({ queryKey: ["agent-config"] });
      }}
    />
  );
}

function UserProfileForm({ config, onSaved }: { config: AgentConfig; onSaved: () => void }) {
  const { onSubmit, submitError } = useFormMutation({
    mutationFn: async (value: UserProfileFormValue) => {
      await api.config.agent.update({
        aiName: config.aiName,
        avatarUri: config.avatarUri,
        userName: value.userName,
        userPersona: value.userPersona,
      });
    },
    onSuccess: onSaved,
  });

  const form = useForm({
    defaultValues: {
      userName: config.userName ?? "You",
      userPersona: config.userPersona ?? "",
    },
    ...schemaValidation(userProfileFormSchema),
    onSubmit,
  });

  return (
    <Section description="这些信息会进入长期上下文，帮助 Buni 更稳定地理解你。" title="你的资料">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field name="userName">
          {(field) => (
            <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label="你的名字">
              <Input onBlur={field.handleBlur} onChange={(event) => field.handleChange(event.target.value)} placeholder="You" value={field.state.value} />
            </FormFieldBlock>
          )}
        </form.Field>

        <form.Field name="userPersona">
          {(field) => (
            <FormFieldBlock label="关于你">
              <Textarea
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="你的兴趣、节奏、偏好、希望 Buni 记住的事..."
                rows={4}
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        {submitError ? <FieldHint tone="destructive">{submitError}</FieldHint> : null}

        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
          {([canSubmit, isSubmitting]) => (
            <Button className="self-end" disabled={!canSubmit} size="sm" type="submit">
              {isSubmitting ? "保存中…" : "保存"}
            </Button>
          )}
        </form.Subscribe>
      </form>
    </Section>
  );
}

export { BuniIdentitySection, UserProfileSection };
