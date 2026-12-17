interface ChannelAliasInput {
  alias: string;
  hasTelegramTargets: boolean;
  platform: string;
  selectedTarget: string;
}

const resolveChannelAlias = (input: ChannelAliasInput): string => {
  const useTargetPicker = input.platform === "telegram" && input.hasTelegramTargets;

  return (useTargetPicker ? input.selectedTarget : input.alias).trim();
};

export type { ChannelAliasInput };
export { resolveChannelAlias };
