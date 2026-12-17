import { type profileSchema, profileUpdateInputSchema } from "@neobuni/contracts";
import { Button } from "@neobuni/ui/components/button";
import { Card, CardContent } from "@neobuni/ui/components/card";
import { Input } from "@neobuni/ui/components/input";
import { useForm } from "@tanstack/react-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";

import { FormFieldBlock } from "@/components/form/FormFieldBlock";
import { FieldHint, Section, SummaryChip, useFormMutation } from "@/features/settings/shared";
import { api } from "@/lib/api";
import { fieldError, schemaValidation, validateInput } from "@/lib/form";

type Profile = typeof profileSchema.Type;

const fetchProfile = () => api.profile.get();

const profileTimezoneFormSchema = Schema.Struct({ timezone: Schema.String }).check(
  Schema.makeFilter((value) =>
    validateInput(profileUpdateInputSchema, {
      timezone: value.timezone.trim().length > 0 ? value.timezone : null,
    })
  )
);

type ProfileTimezoneFormValue = typeof profileTimezoneFormSchema.Type;

const getCurrentBrowserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

function ProfileTimezoneSection() {
  const queryClient = useQueryClient();
  const { data: profile, isLoading } = useQuery({
    queryKey: ["profile"],
    queryFn: fetchProfile,
  });

  const deviceTimezone = getCurrentBrowserTimezone();

  if (isLoading || !profile) {
    return (
      <Section description="这是 reminder scheduling 和时间推算的首选时区来源。未设置时，才会回退到当前设备时区或 server 默认值。" title="Profile 时区">
        <Card size="sm">
          <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
        </Card>
      </Section>
    );
  }

  return (
    <ProfileTimezoneForm
      deviceTimezone={deviceTimezone}
      key={profile.id}
      onSaved={() => {
        queryClient.invalidateQueries({ queryKey: ["profile"] });
        queryClient.invalidateQueries({ queryKey: ["config", "runtime"] });
      }}
      profile={profile}
    />
  );
}

function ProfileTimezoneForm({ profile, deviceTimezone, onSaved }: { profile: Profile; deviceTimezone: string; onSaved: () => void }) {
  const { onSubmit, submitError } = useFormMutation({
    mutationFn: async (value: ProfileTimezoneFormValue) => {
      const timezone = value.timezone.trim();
      await api.profile.update({
        timezone: timezone.length > 0 ? timezone : null,
      });
    },
    onSuccess: onSaved,
  });

  const form = useForm({
    defaultValues: {
      timezone: profile.timezone ?? "",
    },
    ...schemaValidation(profileTimezoneFormSchema),
    onSubmit,
  });

  return (
    <Section description="这是 reminder scheduling 和时间推算的首选时区来源。未设置时，才会回退到当前设备时区或 server 默认值。" title="Profile 时区">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <SummaryChip label="Profile ID" value={profile?.id ?? "加载中…"} />
        <SummaryChip label="当前保存" value={profile?.timezone ?? "未设置"} />
        <SummaryChip label="当前设备" value={deviceTimezone} />
      </div>

      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field name="timezone">
          {(field) => (
            <FormFieldBlock
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              hint="使用 IANA timezone，例如 `Asia/Shanghai`、`America/Los_Angeles`。"
              label="Timezone"
            >
              <Input
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="Asia/Shanghai"
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        {submitError ? <FieldHint tone="destructive">{submitError}</FieldHint> : null}

        <div className="flex items-center justify-between gap-3">
          <Button onClick={() => form.setFieldValue("timezone", deviceTimezone)} type="button" variant="outline">
            使用当前设备时区
          </Button>

          <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
            {([canSubmit, isSubmitting]) => (
              <Button disabled={!canSubmit} size="sm" type="submit">
                {isSubmitting ? "保存中…" : "保存"}
              </Button>
            )}
          </form.Subscribe>
        </div>
      </form>
    </Section>
  );
}

export { ProfileTimezoneSection };
