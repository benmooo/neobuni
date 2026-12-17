import { Effect, Result, Schema } from "effect";
import { createContext, useContext, useState } from "react";

interface ChatDisplayPreferences {
  showThinking: boolean;
}

type ChatDisplayPreferencesContextValue = ChatDisplayPreferences & {
  setShowThinking: (value: boolean) => void;
};

const STORAGE_KEY = "buni-chat-display";

const defaultPreferences: ChatDisplayPreferences = {
  showThinking: false,
};

const chatDisplayPreferencesSchema = Schema.Struct({
  showThinking: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(defaultPreferences.showThinking))),
});

const readStorage = (): ChatDisplayPreferences => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return defaultPreferences;
    }

    const result = Schema.decodeUnknownResult(chatDisplayPreferencesSchema)(JSON.parse(raw));
    return Result.isSuccess(result) ? result.success : defaultPreferences;
  } catch {
    return defaultPreferences;
  }
};

const writeStorage = (value: ChatDisplayPreferences) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
};

const ChatDisplayPreferencesContext = createContext<ChatDisplayPreferencesContextValue>({
  ...defaultPreferences,
  setShowThinking: () => {},
});

function ChatDisplayPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [preferences, setPreferences] = useState<ChatDisplayPreferences>(() => readStorage());

  const setShowThinking = (value: boolean) => {
    const next = {
      ...preferences,
      showThinking: value,
    };

    writeStorage(next);
    setPreferences(next);
  };

  return (
    <ChatDisplayPreferencesContext.Provider
      value={{
        ...preferences,
        setShowThinking,
      }}
    >
      {children}
    </ChatDisplayPreferencesContext.Provider>
  );
}

const useChatDisplayPreferences = () => useContext(ChatDisplayPreferencesContext);

export type { ChatDisplayPreferences };
export { ChatDisplayPreferencesProvider, useChatDisplayPreferences };
