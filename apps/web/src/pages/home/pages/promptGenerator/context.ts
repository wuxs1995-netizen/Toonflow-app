import type { InjectionKey, Ref } from "vue";
import type { WorkflowKind } from "../avatarStudio/types";

export interface PromptTarget {
  mode: WorkflowKind;
  seconds?: number;
  prompt: Ref<string>;
}

export const openPromptGeneratorKey: InjectionKey<(target: PromptTarget) => void> = Symbol("openPromptGenerator");
