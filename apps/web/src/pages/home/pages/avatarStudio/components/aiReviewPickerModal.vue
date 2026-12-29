<template>
  <div
    v-if="reviewPickerTarget && batch && job && candidates.length > 0"
    class="modalBackdrop reviewPickerBackdrop"
    role="dialog"
    aria-modal="true"
    aria-label="AI 质检过程图挑选"
    @click="closeReviewPicker"
  >
    <div class="modalBox modalXl reviewPickerBox" @click.stop>
      <div class="modalHead pickerHead">
        <div class="headTitleWrap">
          <span class="studioTag accent">AI 质检过程图</span>
          <strong class="ellipsis" :title="job.name">{{ job.name }}</strong>
          <span class="mutedText mono ellipsis" :title="jobPathLabel">{{ jobPathLabel }}</span>
          <span class="studioTag num">共 {{ candidates.length }} 张</span>
          <span v-if="currentSelectedAttempt" class="studioTag" :class="job.aiReview?.manualPicked ? 'info' : ''">
            {{ job.aiReview?.manualPicked ? `已手动选用第 ${currentSelectedAttempt} 轮` : `当前默认第 ${currentSelectedAttempt} 轮` }}
          </span>
        </div>

        <div class="headControls">
          <div v-if="refUrl" class="segmented" role="group" aria-label="预览模式">
            <button type="button" :class="{ active: compareMode === 'single' }" @click="compareMode = 'single'">
              <icon-photo :size="13" />
              单图预览
            </button>
            <button type="button" :class="{ active: compareMode === 'side' }" @click="compareMode = 'side'">
              <icon-columns-2 :size="13" />
              对照参考图
            </button>
          </div>
          <button
            type="button"
            class="studioBtn btnSm btnIcon btnGhost"
            title="关闭 (Esc)"
            aria-label="关闭"
            @click="closeReviewPicker"
          >
            <icon-x :size="16" />
          </button>
        </div>
      </div>

      <div class="modalBody pickerBody">
        <div class="pickerMainRow">
          <div class="previewStage">
            <template v-if="activeItem">
              <div v-if="compareMode === 'side' && refUrl" class="sideCompare">
                <div class="sideComparePane">
                  <span class="compareTag">参考图：{{ refLabel }}</span>
                  <img :src="refUrl" alt="参考图" />
                </div>
                <div class="sideComparePane">
                  <span class="compareTag">
                    第 {{ activeItem.attempt }} 轮{{ activeItem.attempt === currentSelectedAttempt ? " · 当前正式图" : "" }}
                  </span>
                  <img :src="candidateUrl(activeItem.attempt)" :alt="`第 ${activeItem.attempt} 轮生成图`" />
                </div>
              </div>
              <div v-else class="singleStage">
                <img :src="candidateUrl(activeItem.attempt)" :alt="`第 ${activeItem.attempt} 轮生成图`" />
                <div class="stageBadges">
                  <span class="stagePill num">第 {{ activeItem.attempt }} / {{ candidates.length }} 轮</span>
                  <span class="stagePill" :class="attemptBadgeClass(activeItem)">
                    {{ attemptBadgeLabel(activeItem) }}
                  </span>
                  <span v-if="activeItem.attempt === currentSelectedAttempt" class="stagePill selectedPill">
                    当前正式图
                  </span>
                </div>
              </div>
            </template>
          </div>

          <aside v-if="activeItem" class="detailPane">
            <div class="detailHead">
              <strong>第 {{ activeItem.attempt }} 轮质检详情</strong>
              <span class="studioTag" :class="attemptTagClass(activeItem)">
                {{ attemptBadgeLabel(activeItem) }}
              </span>
            </div>

            <div class="detailBlock">
              <span class="detailLabel">{{ activeItem.error ? "质检异常" : "AI 质检评估" }}</span>
              <p v-if="activeItem.error" class="errorText detailText">{{ activeItem.error }}</p>
              <p v-else class="detailText">{{ activeItem.reason || "无说明" }}</p>
              <p v-if="activeItem.summary" class="mutedText detailSubText">
                调词方向：{{ activeItem.summary }}
              </p>
            </div>

            <div class="detailMetaGrid">
              <div>
                <span class="detailLabel">随机种子</span>
                <span class="mono num">{{ activeItem.seed !== null && activeItem.seed !== undefined ? activeItem.seed : "未记录" }}</span>
              </div>
              <div>
                <span class="detailLabel">生成时间</span>
                <span class="num">{{ formatTime(activeItem.createdAt) }}</span>
              </div>
            </div>

            <div v-if="activeItem.prompt" class="detailBlock promptBlock">
              <span class="detailLabel">本轮生成提示词</span>
              <div class="promptBox">{{ activeItem.prompt }}</div>
            </div>

            <div v-if="activeItem.negative" class="detailBlock">
              <span class="detailLabel">本轮反向提示词</span>
              <div class="promptBox negBox">{{ activeItem.negative }}</div>
            </div>
          </aside>
        </div>

        <div class="candidateStrip" role="listbox" aria-label="质检各轮候选图">
          <button
            v-for="item in candidates"
            :key="item.attempt"
            type="button"
            role="option"
            :aria-selected="activeAttempt === item.attempt"
            class="candidateCard"
            :class="{
              viewing: activeAttempt === item.attempt,
              picked: item.attempt === currentSelectedAttempt,
            }"
            @click="activeAttempt = item.attempt"
            @dblclick="handlePick(item.attempt)"
          >
            <div class="thumbBox">
              <img :src="candidateUrl(item.attempt)" :alt="`第 ${item.attempt} 轮`" />
              <span class="roundTag num">第 {{ item.attempt }} 轮</span>
              <span v-if="item.attempt === currentSelectedAttempt" class="pickedTag">
                <icon-check :size="11" />
                当前使用
              </span>
            </div>
            <div class="cardMeta">
              <span class="studioTag" :class="attemptTagClass(item)">
                {{ attemptShortLabel(item) }}
              </span>
              <span class="mutedText cardReason" :title="item.error || item.reason">
                {{ item.error || item.reason || "无说明" }}
              </span>
            </div>
          </button>
        </div>
      </div>

      <div class="modalFoot pickerFoot">
        <span class="mutedText footHint">
          默认已采用 AI 质检最终图，挑选完全可选；切换不会删除其他轮次，可随时改选（方向键 ← / → 切换预览）。
        </span>
        <div class="footActions">
          <button type="button" class="studioBtn" @click="closeReviewPicker">关闭</button>
          <button
            v-if="activeItem"
            type="button"
            class="studioBtn btnPrimary"
            :disabled="picking || !canSelect || activeItem.attempt === currentSelectedAttempt"
            @click="handlePick(activeItem.attempt)"
          >
            <icon-check :size="15" />
            {{
              picking
                ? "正在切换…"
                : activeItem.attempt === currentSelectedAttempt
                  ? `已选用第 ${activeItem.attempt} 轮`
                  : `选用第 ${activeItem.attempt} 轮作为正式图`
            }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { IconCheck, IconColumns2, IconPhoto, IconX } from "@tabler/icons-vue";
import { mediaBatchAssetUrl, mediaFileUrl, mediaReviewImageUrl } from "../api";
import { formatTime } from "../naming";
import type { JobAiReviewAttempt } from "../types";
import { useStudio } from "../useStudio";
import { getReviewCandidates, getSelectedReviewAttempt, isJobActiveStatus } from "./pipeline/pipelineHelpers";

const { batches, reviewPickerTarget, closeReviewPicker, controlBatch, pushToast } = useStudio();

const activeAttempt = ref<number>(1);
const compareMode = ref<"single" | "side">("single");
const picking = ref(false);

const batch = computed(() =>
  reviewPickerTarget.value
    ? batches.value.find(b => b.id === reviewPickerTarget.value!.batchId) ?? null
    : null,
);

const job = computed(() =>
  batch.value && reviewPickerTarget.value
    ? batch.value.items.find(item => item.id === reviewPickerTarget.value!.jobId) ?? null
    : null,
);

const candidates = computed(() => getReviewCandidates(job.value?.aiReview));
const currentSelectedAttempt = computed(() => getSelectedReviewAttempt(job.value?.aiReview));
const canSelect = computed(() => Boolean(job.value && job.value.status === "saved" && !isJobActiveStatus(job.value.status)));

const activeItem = computed(() =>
  candidates.value.find(item => item.attempt === activeAttempt.value) ?? candidates.value.at(-1) ?? null,
);

const jobPathLabel = computed(() =>
  job.value?.folder ? `${job.value.folder}/${job.value.outputFile}` : (job.value?.outputFile ?? ""),
);

const refInfo = computed(() => {
  if (!batch.value || !job.value || batch.value.mode === "krea") return null;
  const firstRef = job.value.references?.[0];
  if (firstRef) {
    return {
      url: firstRef.kind === "workspace"
        ? mediaFileUrl(batch.value.workspaceRoot, firstRef.folder, firstRef.filename)
        : mediaBatchAssetUrl(batch.value.id, firstRef.assetId),
      label: firstRef.kind === "workspace"
        ? (firstRef.folder === "." ? firstRef.filename : `${firstRef.folder}/${firstRef.filename}`)
        : firstRef.filename,
    };
  }
  if (job.value.folder && job.value.referenceFile) {
    return {
      url: mediaFileUrl(batch.value.workspaceRoot, job.value.folder, job.value.referenceFile),
      label: job.value.referenceFile,
    };
  }
  return null;
});

const refUrl = computed(() => refInfo.value?.url ?? "");
const refLabel = computed(() => refInfo.value?.label ?? "参考图");

watch(
  reviewPickerTarget,
  target => {
    if (!target) return;
    compareMode.value = "single";
    const list = candidates.value;
    const preferred = target.initialAttempt ?? currentSelectedAttempt.value ?? list.at(-1)?.attempt;
    if (preferred && list.some(item => item.attempt === preferred)) {
      activeAttempt.value = preferred;
    } else if (list.length) {
      activeAttempt.value = list[list.length - 1]!.attempt;
    }
  },
  { immediate: true },
);

watch(candidates, list => {
  if (!list.length) return;
  if (!list.some(item => item.attempt === activeAttempt.value)) {
    activeAttempt.value = currentSelectedAttempt.value ?? list[list.length - 1]!.attempt;
  }
});

function candidateUrl(attempt: number): string {
  if (!batch.value || !job.value) return "";
  return mediaReviewImageUrl(batch.value.id, job.value.id, attempt);
}

function attemptBadgeLabel(item: JobAiReviewAttempt): string {
  if (item.error) return "质检异常";
  return item.passed ? "AI 质检通过" : "AI 判定需重绘";
}

function attemptShortLabel(item: JobAiReviewAttempt): string {
  if (item.error) return "异常";
  return item.passed ? "通过" : "重绘";
}

function attemptTagClass(item: JobAiReviewAttempt): string {
  if (item.error) return "danger";
  return item.passed ? "accent" : "warn";
}

function attemptBadgeClass(item: JobAiReviewAttempt): string {
  if (item.error) return "dangerPill";
  return item.passed ? "passPill" : "warnPill";
}

async function handlePick(attempt: number) {
  if (!batch.value || !job.value || picking.value || !canSelect.value) return;
  if (attempt === currentSelectedAttempt.value) return;
  picking.value = true;
  try {
    await controlBatch(batch.value.id, "select-review-attempt", {
      jobId: job.value.id,
      attempt,
    });
    activeAttempt.value = attempt;
    pushToast({ kind: "success", text: `已将「${job.value.name}」切换为第 ${attempt} 轮生成图` });
  } catch (error) {
    pushToast({ kind: "error", text: error instanceof Error ? error.message : String(error) });
  } finally {
    picking.value = false;
  }
}

function stepCandidate(delta: -1 | 1) {
  const list = candidates.value;
  if (list.length < 2) return;
  const idx = list.findIndex(item => item.attempt === activeAttempt.value);
  const base = idx >= 0 ? idx : 0;
  const next = list[(base + delta + list.length) % list.length];
  if (next) activeAttempt.value = next.attempt;
}

function onKeyDown(e: KeyboardEvent) {
  if (!reviewPickerTarget.value || !candidates.value.length) return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeReviewPicker();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    stepCandidate(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    stepCandidate(1);
  }
}

onMounted(() => window.addEventListener("keydown", onKeyDown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeyDown));
</script>

<style lang="scss" scoped>
.reviewPickerBackdrop {
  z-index: 2070;

  .reviewPickerBox {
    .pickerHead {
      flex-wrap: wrap;
      gap: 8px 12px;

      .headTitleWrap {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;
        flex-wrap: wrap;

        .ellipsis {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          max-width: 240px;
          font-size: 13px;
        }
      }

      .headControls {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
    }

    .pickerBody {
      padding: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;

      .pickerMainRow {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(0, 1fr) 320px;
        overflow: hidden;

        .previewStage {
          min-width: 0;
          min-height: 0;
          background: #0f0f10;
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;

          .compareTag {
            position: absolute;
            left: 12px;
            top: 12px;
            padding: 3px 9px;
            border-radius: var(--studioRadiusSm);
            font-size: 11.5px;
            background: rgba(16, 16, 18, 0.78);
            color: #ffffff;
            backdrop-filter: blur(4px);
            z-index: 2;
          }

          .singleStage {
            position: relative;
            width: 100%;
            height: 100%;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 14px;

            img {
              max-width: 100%;
              max-height: 100%;
              object-fit: contain;
              display: block;
            }

            .stageBadges {
              position: absolute;
              left: 14px;
              top: 14px;
              display: flex;
              align-items: center;
              flex-wrap: wrap;
              gap: 6px;

              .stagePill {
                padding: 3px 9px;
                border-radius: var(--studioRadiusSm);
                font-size: 11.5px;
                font-weight: 500;
                background: rgba(16, 16, 18, 0.78);
                color: #ffffff;
                backdrop-filter: blur(4px);

                &.passPill {
                  background: color-mix(in srgb, var(--studioSuccess) 82%, #111111);
                }

                &.warnPill {
                  background: color-mix(in srgb, var(--studioWarn) 82%, #111111);
                }

                &.dangerPill {
                  background: color-mix(in srgb, var(--studioDanger) 82%, #111111);
                }

                &.selectedPill {
                  background: var(--studioAccent);
                  color: var(--studioAccentInk);
                }
              }
            }
          }
        }

        .detailPane {
          border-left: 1px solid var(--studioBorder);
          background: var(--studioBgSurface);
          padding: 14px 16px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 12px;

          .detailHead {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
          }

          .detailBlock {
            display: flex;
            flex-direction: column;
            gap: 4px;

            .detailText {
              margin: 0;
              font-size: 13px;
              line-height: 1.55;
              white-space: pre-wrap;
              overflow-wrap: anywhere;
            }

            .detailSubText {
              margin: 2px 0 0;
              font-size: 12px;
              line-height: 1.5;
            }

            .promptBox {
              padding: 8px 10px;
              border-radius: var(--studioRadiusSm);
              border: 1px solid var(--studioBorder);
              background: var(--studioBgElevated);
              font-size: 12px;
              line-height: 1.55;
              white-space: pre-wrap;
              overflow-wrap: anywhere;
              max-height: 190px;
              overflow-y: auto;

              &.negBox {
                max-height: 96px;
                color: var(--studioTextSecondary);
              }
            }
          }

          .detailMetaGrid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 8px;
            padding: 8px 10px;
            border-radius: var(--studioRadiusSm);
            background: var(--studioBgElevated);
            font-size: 12px;

            > div {
              display: flex;
              flex-direction: column;
              gap: 2px;
              min-width: 0;
            }
          }

          .detailLabel {
            font-size: 11.5px;
            color: var(--studioTextMuted);
          }
        }
      }

      .candidateStrip {
        display: flex;
        align-items: stretch;
        gap: 10px;
        padding: 12px 16px;
        border-top: 1px solid var(--studioBorder);
        background: var(--studioBgElevated);
        overflow-x: auto;
        flex-shrink: 0;

        .candidateCard {
          width: 184px;
          flex-shrink: 0;
          padding: 6px;
          border-radius: var(--studioRadius);
          border: 1.5px solid var(--studioBorder);
          background: var(--studioBgSurface);
          display: flex;
          flex-direction: column;
          gap: 6px;
          cursor: pointer;
          text-align: left;
          transition: border-color 0.15s, box-shadow 0.15s, transform 0.15s;

          &:hover {
            border-color: var(--studioBorderStrong);
          }

          &.viewing {
            border-color: var(--studioAccent);
            box-shadow: 0 0 0 2px var(--studioAccentSoft);
          }

          &.picked:not(.viewing) {
            border-color: var(--studioSuccess);
          }

          .thumbBox {
            position: relative;
            width: 100%;
            height: 102px;
            border-radius: var(--studioRadiusSm);
            overflow: hidden;
            background: var(--studioBgImage);

            img {
              width: 100%;
              height: 100%;
              object-fit: cover;
              display: block;
            }

            .roundTag {
              position: absolute;
              left: 5px;
              top: 5px;
              padding: 1px 6px;
              border-radius: var(--studioRadiusSm);
              font-size: 10.5px;
              font-weight: 600;
              background: rgba(16, 16, 18, 0.76);
              color: #ffffff;
            }

            .pickedTag {
              position: absolute;
              right: 5px;
              top: 5px;
              display: inline-flex;
              align-items: center;
              gap: 3px;
              padding: 1px 6px;
              border-radius: var(--studioRadiusSm);
              font-size: 10.5px;
              font-weight: 600;
              background: var(--studioAccent);
              color: var(--studioAccentInk);
            }
          }

          .cardMeta {
            display: flex;
            align-items: center;
            gap: 5px;
            min-width: 0;

            .cardReason {
              font-size: 11px;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
            }
          }
        }
      }
    }

    .pickerFoot {
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;

      .footHint {
        font-size: 12px;
      }

      .footActions {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-left: auto;
      }
    }
  }
}

@media (max-width: 820px) {
  .reviewPickerBackdrop {
    .reviewPickerBox {
      .pickerBody {
        .pickerMainRow {
          grid-template-columns: minmax(0, 1fr);
          grid-template-rows: minmax(220px, 1fr) minmax(180px, 240px);

          .detailPane {
            border-left: none;
            border-top: 1px solid var(--studioBorder);
          }
        }
      }
    }
  }
}
</style>
