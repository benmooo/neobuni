import {
  OPENCODE_DEFAULT_BASE_URL,
  type ProviderConfig,
  type ProviderProtocol,
  type ProviderVendor,
  providerConfigInputSchema,
  webSearchProviderConfigInputSchema,
} from "@neobuni/contracts";
import { Button } from "@neobuni/ui/components/button";
import { Card, CardContent } from "@neobuni/ui/components/card";
import { Input } from "@neobuni/ui/components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@neobuni/ui/components/select";
import { Switch } from "@neobuni/ui/components/switch";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";
import { useState } from "react";

import { FormFieldBlock, FormToggleField } from "@/components/form/FormFieldBlock";
import { api } from "@/lib/api";
import { fieldError, schemaValidation, validateInput } from "@/lib/form";

import { FieldHint, getMutationErrorMessage, Section, SelectField, SliderField, useFormMutation } from "./shared";

type ProviderProtocolValue = ProviderProtocol;
type ProviderValue = ProviderVendor;
type EmbeddingProviderValue = "openai" | "openrouter" | "qwen";
type ReasoningProviderValue = "openai" | "openrouter" | "deepseek" | "qwen" | "opencode";

interface ProviderPreset {
  apiKeyPlaceholder: string;
  baseUrl: string;
  baseUrlPlaceholder: string;
  model: string;
  note: string;
  protocol: ProviderProtocolValue;
}

const chatProviderPresets: Record<ProviderValue, ProviderPreset> = {
  mock: {
    protocol: "mock",
    model: "buni-mock",
    baseUrl: "",
    baseUrlPlaceholder: "",
    note: "Mock 模式不需要 API Key，适合本地 UI 联调。",
    apiKeyPlaceholder: "",
  },
  openai: {
    protocol: "openai",
    model: "gpt-5.4-mini",
    baseUrl: "",
    baseUrlPlaceholder: "https://api.openai.com/v1",
    note: "OpenAI 可直接留空 Base URL，默认走官方地址。",
    apiKeyPlaceholder: "sk-...",
  },
  openrouter: {
    protocol: "openai",
    model: "openai/gpt-5",
    baseUrl: "https://openrouter.ai/api/v1",
    baseUrlPlaceholder: "https://openrouter.ai/api/v1",
    note: "OpenRouter 聊天模型通常使用 provider/model 格式；默认走官方 API 地址。",
    apiKeyPlaceholder: "sk-or-v1-...",
  },
  anthropic: {
    protocol: "anthropic",
    model: "claude-sonnet-4-20250514",
    baseUrl: "",
    baseUrlPlaceholder: "https://api.anthropic.com",
    note: "Anthropic 可直接留空 Base URL，默认走官方地址。",
    apiKeyPlaceholder: "sk-ant-...",
  },
  deepseek: {
    protocol: "anthropic",
    model: "deepseek-v4-flash",
    baseUrl: "https://api.deepseek.com/anthropic",
    baseUrlPlaceholder: "https://api.deepseek.com/anthropic",
    note: "聊天链路默认使用 DeepSeek 官方 Anthropic-compatible 地址。",
    apiKeyPlaceholder: "sk-...",
  },
  qwen: {
    protocol: "openai",
    model: "qwen-plus",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    baseUrlPlaceholder: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    note: "默认使用 DashScope 国际站；北京地域可改为 https://dashscope.aliyuncs.com/compatible-mode/v1。",
    apiKeyPlaceholder: "sk-...",
  },
  opencode: {
    protocol: "openai",
    model: "deepseek-v4.1-flash",
    baseUrl: OPENCODE_DEFAULT_BASE_URL,
    baseUrlPlaceholder: OPENCODE_DEFAULT_BASE_URL,
    note: "OpenCode Go（$10/月）：Base URL 必须带 /go，即 https://opencode.ai/inference/go/openai/v1；Console 按量计费才用不带 /go 的地址。额度按月美元上限计算，-free 模型只能在 OpenCode 客户端里用。",
    apiKeyPlaceholder: "sk-...",
  },
};

const memoryEmbeddingPresets: Record<EmbeddingProviderValue, ProviderPreset> = {
  openai: {
    protocol: "openai",
    model: "text-embedding-3-small",
    baseUrl: "",
    baseUrlPlaceholder: "https://api.openai.com/v1",
    note: "OpenAI 可直接留空 Base URL，默认走官方地址。",
    apiKeyPlaceholder: "sk-...",
  },
  openrouter: {
    protocol: "openai",
    model: "openai/text-embedding-3-small",
    baseUrl: "https://openrouter.ai/api/v1",
    baseUrlPlaceholder: "https://openrouter.ai/api/v1",
    note: "OpenRouter embedding 默认仍走 OpenAI-compatible 接口；当前向量库存储固定使用 1024 维。",
    apiKeyPlaceholder: "sk-or-v1-...",
  },
  qwen: {
    protocol: "openai",
    model: "text-embedding-v4",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    baseUrlPlaceholder: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    note: "默认使用 北京地域；国际站可改为 https://dashscope-intl.aliyuncs.com/compatible-mode/v1。",
    apiKeyPlaceholder: "sk-...",
  },
};

const memoryReasoningPresets: Record<ReasoningProviderValue, ProviderPreset> = {
  openai: {
    protocol: "openai",
    model: "gpt-5.4-mini",
    baseUrl: "",
    baseUrlPlaceholder: "https://api.openai.com/v1",
    note: "OpenAI 可直接留空 Base URL，默认走官方地址。",
    apiKeyPlaceholder: "sk-...",
  },
  openrouter: {
    protocol: "openai",
    model: "openai/gpt-5",
    baseUrl: "https://openrouter.ai/api/v1",
    baseUrlPlaceholder: "https://openrouter.ai/api/v1",
    note: "OpenRouter reasoning 默认也走 OpenAI-compatible chat completions；模型名通常为 provider/model。",
    apiKeyPlaceholder: "sk-or-v1-...",
  },
  deepseek: {
    protocol: "openai",
    model: "deepseek-v4-flash",
    baseUrl: "https://api.deepseek.com",
    baseUrlPlaceholder: "https://api.deepseek.com",
    note: "默认使用 DeepSeek 官方 OpenAI-compatible 地址。",
    apiKeyPlaceholder: "sk-...",
  },
  qwen: {
    protocol: "openai",
    model: "qwen-plus",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    baseUrlPlaceholder: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    note: "如果你想用 Qwen 做 reasoning，默认使用 DashScope 北京地域。",
    apiKeyPlaceholder: "sk-...",
  },
  opencode: {
    protocol: "openai",
    model: "deepseek-v4.1-flash",
    baseUrl: OPENCODE_DEFAULT_BASE_URL,
    baseUrlPlaceholder: OPENCODE_DEFAULT_BASE_URL,
    note: "学习细化与检查判分都走这条链路。deepseek-v4.1-flash 最快最省（需在 Console 把 DeepSeek 的 Regions 设为 Global）；glm-5.3-flash 是更稳的备选。Go 必须在 /inference/go/... 上调用，Console 按量计费则去掉 /go。",
    apiKeyPlaceholder: "sk-...",
  },
};

const WEB_SEARCH_DEFAULT_BASE_URL = "https://api.deepseek.com";
const WEB_SEARCH_SECTION_DESCRIPTION = "Study Scout 联网检索用的 DeepSeek Search / Fetch 密钥（与推理 provider 分开）";

interface WebSearchFormValue {
  apiKey: string;
  baseUrl: string;
  enabled: boolean;
}

const CHAT_PROVIDER_QUERY_KEY = ["config", "provider"] as const;
const EMBEDDING_PROVIDER_QUERY_KEY = ["config", "provider", "memory_embedding"] as const;
const REASONING_PROVIDER_QUERY_KEY = ["config", "provider", "memory_reasoning"] as const;
const WEB_SEARCH_QUERY_KEY = ["config", "provider", "web_search"] as const;

const providerBaseFields = {
  model: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  apiKey: Schema.Trim.check(Schema.isMaxLength(400)),
  baseUrl: Schema.Trim.check(Schema.isMaxLength(500)),
  enabled: Schema.Boolean,
};

const embeddingProviderFormSchema = providerConfigInputSchema.check(
  Schema.makeFilter((value) =>
    value.provider === "openai" || value.provider === "openrouter" || value.provider === "qwen"
      ? undefined
      : {
          path: ["provider"],
          issue: "Unsupported embedding provider.",
        }
  )
);

const reasoningProviderFormSchema = Schema.Struct({
  provider: Schema.Literals(["openai", "openrouter", "deepseek", "qwen", "opencode"]),
  protocol: Schema.Literals(["openai"]),
  ...providerBaseFields,
  digestThreshold: Schema.Int.check(Schema.isGreaterThanOrEqualTo(10), Schema.isLessThanOrEqualTo(100)),
}).check(
  Schema.makeFilter((value) =>
    validateInput(providerConfigInputSchema, {
      ...value,
      metadata: { digestThreshold: value.digestThreshold },
    })
  )
);

const getEmbeddingPreset = (provider: ProviderValue): ProviderPreset =>
  provider === "openai" || provider === "openrouter" || provider === "qwen" ? memoryEmbeddingPresets[provider] : memoryEmbeddingPresets.qwen;

const getReasoningPreset = (provider: ProviderValue): ProviderPreset =>
  provider === "openai" || provider === "openrouter" || provider === "deepseek" || provider === "qwen" || provider === "opencode"
    ? memoryReasoningPresets[provider]
    : memoryReasoningPresets.deepseek;

interface ProviderFormState {
  apiKey: string;
  baseUrl: string;
  digestThreshold: number;
  enabled: boolean;
  model: string;
  protocol: ProviderProtocolValue;
  provider: ProviderValue;
}

interface ProviderFormConfig {
  description: string;
  fixedField?: { label: string; value: string };
  modelLabel: string;
  options: readonly { label: string; value: ProviderValue }[];
  presetFor: (provider: ProviderValue) => ProviderPreset;
  schema: Schema.ConstraintDecoder<unknown>;
  threshold?: { hint: (value: number) => string; label: string };
  title: string;
}

const chatProviderConfig: ProviderFormConfig = {
  title: "聊天模型",
  description: "用于日常对话主链的模型提供商",
  schema: providerConfigInputSchema,
  presetFor: (provider) => chatProviderPresets[provider],
  modelLabel: "模型",
  options: [
    { value: "mock", label: "Mock" },
    { value: "openai", label: "OpenAI" },
    { value: "openrouter", label: "OpenRouter" },
    { value: "anthropic", label: "Anthropic" },
    { value: "deepseek", label: "DeepSeek" },
    { value: "qwen", label: "Qwen" },
    { value: "opencode", label: "OpenCode（Go / Console）" },
  ],
};

const embeddingProviderConfig: ProviderFormConfig = {
  title: "记忆向量化",
  description: "用于记忆写入和 recall query 的文本 embedding",
  schema: embeddingProviderFormSchema,
  presetFor: getEmbeddingPreset,
  modelLabel: "Embedding 模型",
  fixedField: { label: "向量维度", value: "1024" },
  options: [
    { value: "qwen", label: "Qwen" },
    { value: "openai", label: "OpenAI" },
    { value: "openrouter", label: "OpenRouter" },
  ],
};

const reasoningProviderConfig: ProviderFormConfig = {
  title: "记忆理解与路由",
  description: "用于 digest 提取与 recall 前的判断和路由",
  schema: reasoningProviderFormSchema,
  presetFor: getReasoningPreset,
  modelLabel: "Reasoning 模型",
  threshold: {
    label: "自动摘要阈值（消息数）",
    hint: (value) => `当前阈值 ${value}`,
  },
  options: [
    { value: "deepseek", label: "DeepSeek" },
    { value: "openai", label: "OpenAI" },
    { value: "openrouter", label: "OpenRouter" },
    { value: "qwen", label: "Qwen" },
    { value: "opencode", label: "OpenCode（Go / Console）" },
  ],
};

const buildWebSearchInitialValue = (config: ProviderConfig | null | undefined): WebSearchFormValue => ({
  apiKey: config?.apiKey ?? "",
  baseUrl: config?.baseUrl || WEB_SEARCH_DEFAULT_BASE_URL,
  enabled: config?.enabled ?? true,
});

const shouldReplacePresetValue = (value: string, previousDefault: string) => value.trim().length === 0 || value === previousDefault;

const getBaseUrlLabel = (provider: ProviderValue) =>
  provider === "openai" || provider === "openrouter" || provider === "anthropic" ? "Base URL（可选）" : "Base URL";

const buildProviderInitialValue = (
  config: ProviderConfig | null | undefined,
  presetFor: (provider: ProviderValue) => ProviderPreset,
  defaultProvider: ProviderValue
): ProviderFormState => {
  const provider = config?.provider ?? defaultProvider;
  const preset = presetFor(provider);
  const metadata = config?.metadata;

  return {
    provider,
    protocol: config?.protocol ?? preset.protocol,
    model: config?.model || preset.model,
    apiKey: config?.apiKey ?? "",
    baseUrl: config?.baseUrl || preset.baseUrl,
    enabled: config?.enabled ?? true,
    digestThreshold: typeof metadata?.digestThreshold === "number" ? metadata.digestThreshold : 50,
  };
};

function OpenCodeModelPicker({ baseUrl, model, onSelect }: { baseUrl: string; model: string; onSelect: (value: string) => void }) {
  const [models, setModels] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const loadModels = useMutation({
    mutationFn: () => api.config.providerModels({ provider: "opencode", baseUrl }),
    onSuccess: (result) => {
      setError(null);
      setModels(result.models);
    },
    onError: (mutationError) => {
      setError(getMutationErrorMessage(mutationError));
    },
  });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Button onClick={() => loadModels.mutate()} size="sm" type="button" variant="outline">
          {loadModels.isPending ? "拉取中…" : "拉取可用模型"}
        </Button>
        {models.length > 0 ? (
          <Select
            onValueChange={(value) => {
              if (value) {
                onSelect(value);
              }
            }}
            value={model}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="选择一个模型" />
            </SelectTrigger>
            <SelectContent>
              {models.map((entry) => (
                <SelectItem key={entry} value={entry}>
                  {entry}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <FieldHint>从 OpenCode 官方模型表拉取，不使用 Go 额度。</FieldHint>
        )}
      </div>
      {error ? <FieldHint tone="destructive">{error}</FieldHint> : null}
    </div>
  );
}

function ProviderSectionLoading({ title, description }: { title: string; description: string }) {
  return (
    <Section description={description} title={title}>
      <Card size="sm">
        <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
      </Card>
    </Section>
  );
}

function ProviderConfigForm({
  config,
  initialValue,
  onSaved,
  save,
}: {
  config: ProviderFormConfig;
  initialValue: ProviderFormState;
  onSaved: () => void;
  save: (value: ProviderFormState) => Promise<void>;
}) {
  const { onSubmit, submitError } = useFormMutation({ mutationFn: save, onSuccess: onSaved });
  const form = useForm({
    defaultValues: initialValue,
    ...schemaValidation(config.schema),
    onSubmit,
  });
  const threshold = config.threshold;

  return (
    <Section description={config.description} title={config.title}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field name="provider">
          {(field) => (
            <SelectField
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              label="提供商"
              onChange={(nextValue) => {
                const currentPreset = config.presetFor(field.state.value);
                const nextPreset = config.presetFor(nextValue);
                field.handleChange(nextValue);
                form.setFieldValue("protocol", nextPreset.protocol);

                if (shouldReplacePresetValue(form.state.values.model, currentPreset.model)) {
                  form.setFieldValue("model", nextPreset.model);
                }

                if (shouldReplacePresetValue(form.state.values.baseUrl, currentPreset.baseUrl)) {
                  form.setFieldValue("baseUrl", nextPreset.baseUrl);
                }
              }}
              options={config.options}
              value={field.state.value}
            />
          )}
        </form.Field>

        <form.Subscribe selector={(state) => state.values.provider}>
          {(provider) => {
            const preset = config.presetFor(provider);

            return (
              <>
                <form.Field name="model">
                  {(field) => (
                    <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label={config.modelLabel}>
                      <Input
                        onBlur={field.handleBlur}
                        onChange={(event) => field.handleChange(event.target.value)}
                        placeholder={preset.model}
                        value={field.state.value}
                      />
                      {provider === "opencode" ? (
                        <form.Subscribe selector={(state) => state.values.baseUrl}>
                          {(baseUrl) => <OpenCodeModelPicker baseUrl={baseUrl} model={field.state.value} onSelect={field.handleChange} />}
                        </form.Subscribe>
                      ) : null}
                    </FormFieldBlock>
                  )}
                </form.Field>

                <form.Field name="protocol">
                  {(field) => (
                    <FormFieldBlock label="协议">
                      <Input disabled value={field.state.value} />
                    </FormFieldBlock>
                  )}
                </form.Field>

                {config.fixedField ? (
                  <FormFieldBlock label={config.fixedField.label}>
                    <Input disabled value={config.fixedField.value} />
                  </FormFieldBlock>
                ) : null}

                {preset.protocol === "mock" ? null : (
                  <>
                    <form.Field name="apiKey">
                      {(field) => (
                        <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label="API Key">
                          <Input
                            onBlur={field.handleBlur}
                            onChange={(event) => field.handleChange(event.target.value)}
                            placeholder={preset.apiKeyPlaceholder}
                            type="password"
                            value={field.state.value}
                          />
                        </FormFieldBlock>
                      )}
                    </form.Field>

                    <form.Field name="baseUrl">
                      {(field) => (
                        <FormFieldBlock
                          error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
                          hint={preset.note}
                          label={getBaseUrlLabel(provider)}
                        >
                          <Input
                            onBlur={field.handleBlur}
                            onChange={(event) => field.handleChange(event.target.value)}
                            placeholder={preset.baseUrlPlaceholder}
                            value={field.state.value}
                          />
                        </FormFieldBlock>
                      )}
                    </form.Field>
                  </>
                )}

                {threshold ? (
                  <form.Field name="digestThreshold">
                    {(field) => (
                      <SliderField
                        error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
                        hint={threshold.hint(field.state.value)}
                        label={threshold.label}
                        max={100}
                        min={10}
                        onChange={field.handleChange}
                        step={10}
                        value={field.state.value}
                      />
                    )}
                  </form.Field>
                ) : null}
              </>
            );
          }}
        </form.Subscribe>

        <form.Field name="enabled">
          {(field) => (
            <FormToggleField label="启用">
              <Switch checked={field.state.value} onCheckedChange={field.handleChange} />
            </FormToggleField>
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

function ChatProviderSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: CHAT_PROVIDER_QUERY_KEY,
    queryFn: () => api.config.provider.get(),
  });

  if (isLoading) {
    return <ProviderSectionLoading description={chatProviderConfig.description} title={chatProviderConfig.title} />;
  }

  return (
    <ProviderConfigForm
      config={chatProviderConfig}
      initialValue={buildProviderInitialValue(config, chatProviderConfig.presetFor, "mock")}
      key={config?.id ?? "provider-config-chat-default"}
      onSaved={() => {
        queryClient.invalidateQueries({ queryKey: CHAT_PROVIDER_QUERY_KEY });
      }}
      save={async ({ provider, protocol, model, apiKey, baseUrl, enabled }) => {
        await api.config.provider.update({ provider, protocol, model, apiKey, baseUrl, enabled, metadata: {} });
      }}
    />
  );
}

function MemoryEmbeddingSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: EMBEDDING_PROVIDER_QUERY_KEY,
    queryFn: () => api.config.provider.memoryEmbedding.get(),
  });

  if (isLoading) {
    return <ProviderSectionLoading description={embeddingProviderConfig.description} title={embeddingProviderConfig.title} />;
  }

  return (
    <ProviderConfigForm
      config={embeddingProviderConfig}
      initialValue={buildProviderInitialValue(config, embeddingProviderConfig.presetFor, "qwen")}
      key={config?.id ?? "provider-config-memory-embedding-default"}
      onSaved={() => {
        queryClient.invalidateQueries({ queryKey: EMBEDDING_PROVIDER_QUERY_KEY });
      }}
      save={async ({ provider, protocol, model, apiKey, baseUrl, enabled }) => {
        await api.config.provider.memoryEmbedding.update({
          provider,
          protocol,
          model,
          apiKey,
          baseUrl,
          enabled,
          metadata: { dimension: 1024 },
        });
      }}
    />
  );
}

function MemoryReasoningSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: REASONING_PROVIDER_QUERY_KEY,
    queryFn: () => api.config.provider.memoryReasoning.get(),
  });

  if (isLoading) {
    return <ProviderSectionLoading description={reasoningProviderConfig.description} title={reasoningProviderConfig.title} />;
  }

  return (
    <ProviderConfigForm
      config={reasoningProviderConfig}
      initialValue={buildProviderInitialValue(config, reasoningProviderConfig.presetFor, "deepseek")}
      key={config?.id ?? "provider-config-memory-reasoning-default"}
      onSaved={() => {
        queryClient.invalidateQueries({ queryKey: REASONING_PROVIDER_QUERY_KEY });
      }}
      save={async ({ provider, protocol, model, apiKey, baseUrl, enabled, digestThreshold }) => {
        await api.config.provider.memoryReasoning.update({
          provider,
          protocol,
          model,
          apiKey,
          baseUrl,
          enabled,
          metadata: { digestThreshold },
        });
      }}
    />
  );
}

function WebSearchSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: WEB_SEARCH_QUERY_KEY,
    queryFn: () => api.config.provider.webSearch.get(),
  });

  if (isLoading) {
    return (
      <Section description={WEB_SEARCH_SECTION_DESCRIPTION} title="联网搜索">
        <Card size="sm">
          <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
        </Card>
      </Section>
    );
  }

  return (
    <WebSearchForm
      initialValue={buildWebSearchInitialValue(config)}
      key={config?.id ?? "provider-config-web-search-default"}
      onSaved={() => {
        queryClient.invalidateQueries({
          queryKey: WEB_SEARCH_QUERY_KEY,
        });
      }}
    />
  );
}

function WebSearchForm({ initialValue, onSaved }: { initialValue: WebSearchFormValue; onSaved: () => void }) {
  const {
    mutation: save,
    onSubmit,
    submitError,
  } = useFormMutation({
    mutationFn: async (next: WebSearchFormValue) => {
      await api.config.provider.webSearch.update({
        provider: "deepseek",
        ...next,
      });
    },
    onSuccess: onSaved,
  });

  const form = useForm({
    defaultValues: initialValue,
    ...schemaValidation(webSearchProviderConfigInputSchema),
    onSubmit,
  });

  return (
    <Section description={WEB_SEARCH_SECTION_DESCRIPTION} title="联网搜索">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field name="apiKey">
          {(field) => (
            <FormFieldBlock
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              hint="按 $0.75 / 1000 次成功请求计费，从 DeepSeek 平台余额扣除；OpenCode Go 订阅不代理这个接口。"
              label="API Key"
            >
              <Input
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="sk-..."
                type="password"
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        <form.Field name="baseUrl">
          {(field) => (
            <FormFieldBlock
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              hint="默认 https://api.deepseek.com；请求时会自动拼接 /v1/tools/search 与 /v1/tools/fetch。"
              label="Base URL"
            >
              <Input
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder={WEB_SEARCH_DEFAULT_BASE_URL}
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        <form.Field name="enabled">
          {(field) => (
            <FormToggleField label="启用">
              <Switch checked={field.state.value} onCheckedChange={field.handleChange} />
            </FormToggleField>
          )}
        </form.Field>

        {submitError ? <FieldHint tone="destructive">{submitError}</FieldHint> : null}

        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
          {([canSubmit, isSubmitting]) => (
            <Button className="self-end" disabled={!canSubmit || save.isPending} size="sm" type="submit">
              {isSubmitting ? "保存中…" : "保存"}
            </Button>
          )}
        </form.Subscribe>
      </form>
    </Section>
  );
}

export { ChatProviderSection, MemoryEmbeddingSection, MemoryReasoningSection, WebSearchSection };
