import { Button } from "@neobuni/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@neobuni/ui/components/dialog";
import { Input } from "@neobuni/ui/components/input";
import { useForm } from "@tanstack/react-form";
import { Schema } from "effect";

import { FormFieldBlock } from "@/components/form/FormFieldBlock";
import { fieldError, schemaValidation } from "@/lib/form";

import { useRenameConversation } from "../../hooks/use-conversation-list";

interface Props {
  conversationId: string;
  currentTitle: string;
  onClose: () => void;
  open: boolean;
}

const renameConversationSchema = Schema.Struct({
  title: Schema.Trim.check(Schema.isMinLength(1, { message: "请输入新名称。" }), Schema.isMaxLength(120, { message: "请输入新名称。" })),
});

function RenameDialog({ open, onClose, conversationId, currentTitle }: Props) {
  const rename = useRenameConversation();

  const form = useForm({
    defaultValues: {
      title: currentTitle,
    },
    ...schemaValidation(renameConversationSchema),
    onSubmit: async ({ value }) => {
      const trimmed = value.title.trim();

      if (trimmed === currentTitle) {
        onClose();
        return;
      }

      await rename.mutateAsync({ id: conversationId, title: trimmed });
      onClose();
    },
  });

  return (
    <Dialog onOpenChange={(value) => !value && onClose()} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>重命名对话</DialogTitle>
        </DialogHeader>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void form.handleSubmit();
          }}
        >
          <form.Field name="title">
            {(field) => (
              <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label="名称">
                <Input
                  autoFocus
                  maxLength={120}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  placeholder="输入新名称"
                  value={field.state.value}
                />
              </FormFieldBlock>
            )}
          </form.Field>

          <DialogFooter className="mt-4">
            <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
              {([canSubmit, isSubmitting]) => (
                <Button disabled={!canSubmit || rename.isPending} size="sm" type="submit">
                  {isSubmitting ? "保存中…" : "保存"}
                </Button>
              )}
            </form.Subscribe>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export { RenameDialog };
