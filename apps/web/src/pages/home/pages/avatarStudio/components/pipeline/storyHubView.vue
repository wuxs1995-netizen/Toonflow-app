<template>
  <div class="storyHubScroll">
    <section v-if="theaterVideos.length > 0 || readyEpisodeVideos.length >= 2" class="cardPanel storyTheaterCard">
      <div class="sectionHead">
        <div class="titleGroup">
          <icon-movie :size="16" class="accentIcon" />
          <strong>全剧成片影院 & 多集串联</strong>
          <span class="studioTag accent num">已完成剧集成片 {{ readyEpisodeVideos.length }} / {{ data.episodes.length }}</span>
          <span v-if="data.compiledVideos.length > 0" class="studioTag info num">
            全剧合集 {{ data.compiledVideos.length }} 条
          </span>
        </div>

        <div class="headActions">
          <button
            v-if="concatting"
            type="button"
            class="studioBtn btnSm btnDanger"
            @click="emit('stopConcatEpisodes')"
          >
            <icon-player-stop :size="12" />
            停止串联 ({{ formatDuration(concatElapsedMs) }})
          </button>
          <button
            v-else
            type="button"
            class="studioBtn btnSm btnPrimary"
            :disabled="readyEpisodeVideos.length < 2"
            title="将所有已出成片的剧集按集序拼接为 1 条完整长视频"
            @click="handleConcatAllReady"
          >
            <icon-movie :size="13" />
            串联拼接全剧成片 ({{ readyEpisodeVideos.length }} 集)
          </button>
          <videoResult
            v-if="activeTheaterItem"
            variant="download"
            :root="story.workspaceRoot"
            :job="activeTheaterItem.playable"
          />
        </div>
      </div>

      <div v-if="theaterVideos.length > 0" class="theaterGrid">
        <div class="theaterPlayerBox">
          <videoResult
            v-if="activeTheaterItem"
            :key="`${activeTheaterItem.key}:${activeTheaterItem.version}`"
            :root="story.workspaceRoot"
            :job="activeTheaterItem.playable"
          />
        </div>
        <div class="theaterListBox">
          <div class="listTitle">全剧与各集成片 ({{ theaterVideos.length }})</div>
          <div class="listScroll">
            <button
              v-for="item in theaterVideos"
              :key="item.key"
              type="button"
              class="theaterListBtn"
              :class="{ active: activeTheaterItem?.key === item.key }"
              @click="selectedTheaterKey = item.key"
            >
              <div class="listBtnHead">
                <span class="studioTag" :class="item.kind === 'compiled' ? 'accent' : 'info'">
                  {{ item.badge }}
                </span>
                <strong class="mono listBtnName">{{ item.filename }}</strong>
              </div>
              <span class="mutedText num listBtnMeta">{{ item.meta }}</span>
            </button>
          </div>
        </div>
      </div>

      <videoPostProcessBar
        v-if="activeTheaterItem && activeTheaterItem.playable.folder"
        :root="story.workspaceRoot"
        :folder="activeTheaterItem.playable.folder"
        :filename="activeTheaterItem.filename"
        :storyId="story.id"
        @processed="payload => { selectedTheaterKey = `compiled:${payload.processed.id}`; }"
      />
    </section>

    <div class="storyMainGrid">
      <div class="storySetupCol">
        <section class="cardPanel storyCard">
          <div class="sectionHead">
            <div class="titleGroup">
              <strong>1. 故事背景、风格与核心想法</strong>
              <span class="mutedText">设定一次，全剧所有剧集统一沿用</span>
            </div>
            <button
              type="button"
              class="studioBtn btnSm btnGhost"
              @click="showExpandRule = !showExpandRule"
            >
              <icon-adjustments :size="13" />
              {{ showExpandRule ? "收起编剧指令" : "自定义编剧指令" }}
            </button>
          </div>

          <div class="specGrid">
            <div class="fieldGroup">
              <span class="fieldLabel">全剧画幅</span>
              <div class="segmented" role="group" aria-label="全剧画幅比例">
                <button
                  v-for="r in ratioOptions"
                  :key="r.id"
                  type="button"
                  :class="{ active: data.aspectRatio === r.id }"
                  @click="updateData({ aspectRatio: r.id })"
                >
                  {{ r.label }}
                </button>
              </div>
            </div>

            <div class="fieldGroup">
              <span class="fieldLabel">剧集数量</span>
              <div class="epCountRow">
                <div class="segmented" role="group" aria-label="规划集数模式">
                  <button
                    type="button"
                    :class="{ active: data.episodeCountMode === 'auto' }"
                    @click="updateData({ episodeCountMode: 'auto' })"
                  >
                    自动规划
                  </button>
                  <button
                    type="button"
                    :class="{ active: data.episodeCountMode === 'fixed' }"
                    @click="updateData({ episodeCountMode: 'fixed' })"
                  >
                    指定集数
                  </button>
                </div>
                <input
                  v-if="data.episodeCountMode === 'fixed'"
                  :value="data.targetEpisodeCount"
                  class="studioInput num epCountInput"
                  type="number"
                  min="2"
                  max="20"
                  @input="onEpisodeCountInput"
                />
              </div>
            </div>

            <div class="fieldGroup">
              <span class="fieldLabel">故事保存目录</span>
              <select
                :value="data.parentFolder"
                class="studioSelect"
                :disabled="Boolean(data.storyFolder)"
                @change="updateData({ parentFolder: ($event.target as HTMLSelectElement).value })"
              >
                <option v-for="opt in folderOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
              <span v-if="data.storyFolder" class="mutedText mono folderHint">
                目录：{{ data.storyFolder }}
              </span>
            </div>
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>全剧默认 AI 文本 / 视觉模型</span>
              <span class="mutedText">各集默认沿用此模型，也可在右侧每集卡片单独切换</span>
            </div>
            <aiModelBindingPicker
              variant="field"
              placement="bottom-start"
              :modelValue="data.aiBinding"
              :globalConfig="bootstrap?.aiConfig"
              :globalReady="bootstrap?.aiKeyConfigured"
              title="全剧默认 AI 模型"
              subtitle="故事拓展、角色规划以及未单独覆盖的剧集均使用此配置"
              inheritSourceName="工坊全局"
              inheritTag="跟随全局"
              overrideTag="全剧指定"
              @update:modelValue="val => updateData({ aiBinding: val })"
            />
          </div>

          <div class="fieldGroup">
            <span class="fieldLabel">世界观与时代背景（可选）</span>
            <textarea
              :value="data.background"
              class="studioTextarea"
              rows="3"
              maxlength="4000"
              :readonly="expanding"
              placeholder="例如：近未来雨季不停的滨海旧城，霓虹与老式骑楼并存；主角经营一间只在午夜开放的旧书店，每件旧物都寄存着一段回忆…"
              @input="updateData({ background: ($event.target as HTMLTextAreaElement).value })"
            />
          </div>

          <div class="fieldGroup">
            <div class="fieldLabel">
              <span>简单故事描述 / 核心想法</span>
              <span class="mutedText num">{{ data.premise.length }} / 6000</span>
            </div>
            <textarea
              :value="data.premise"
              class="studioTextarea premiseArea"
              rows="4"
              maxlength="6000"
              :readonly="expanding"
              placeholder="写下你的简单想法即可，AI 会将其拓展成完整起承转合的故事并拆分为多集。例如：女主林夏在深夜旧书店里先后遇到三位带着神秘物件的客人，串联起自己尘封已久的过往，最终在天亮时做出新的选择…"
              @input="updateData({ premise: ($event.target as HTMLTextAreaElement).value })"
            />
          </div>

          <div class="stylePresetBox">
            <div class="styleHead">
              <span class="fieldLabelText">全剧画面与视频风格预设</span>
              <span class="mutedText">{{ currentStyleDesc }}</span>
            </div>
            <div class="styleChips" role="group" aria-label="全剧画面风格预设">
              <button
                v-for="preset in storyboardStylePresets"
                :key="preset.id"
                type="button"
                class="studioChip"
                :class="{ active: data.stylePresetId === preset.id }"
                :title="preset.shortDesc"
                @click="selectStyle(preset.id)"
              >
                {{ preset.label }}
              </button>
            </div>
            <input
              v-if="data.stylePresetId === 'custom'"
              :value="data.customStyleText"
              class="studioInput"
              maxlength="400"
              placeholder="输入自定义全剧画面与拍摄风格…"
              @input="updateCustomStyle(($event.target as HTMLInputElement).value)"
            />
          </div>

          <div v-if="showExpandRule" class="expandRuleBox">
            <div class="ruleHead">
              <span class="fieldLabelText">AI 故事拓展与分集规则</span>
              <button
                v-if="expandSystemPrompt !== defaultExpandPrompt"
                type="button"
                class="studioBtn btnSm btnGhost"
                @click="emit('update:expandSystemPrompt', defaultExpandPrompt)"
              >
                <icon-rotate :size="12" />
                恢复内置规则
              </button>
            </div>
            <textarea
              :value="expandSystemPrompt"
              class="studioTextarea mono ruleArea"
              rows="6"
              maxlength="16000"
              :readonly="expanding"
              @input="emit('update:expandSystemPrompt', ($event.target as HTMLTextAreaElement).value)"
            />
          </div>

          <div class="expandFooter">
            <div class="expandStatus">
              <span v-if="expanding" class="num">
                AI 正在拓展完整故事大纲并规划多集剧本… 已耗时 {{ formatDuration(expandElapsedMs) }}
              </span>
              <span v-else-if="expandError" class="errorText">{{ expandError }}</span>
              <span v-else class="mutedText">
                生成全剧大纲与分集剧本后，可任意编辑修改，再分别进入各集按流水线出图出视频。
              </span>
            </div>
            <div class="expandBtns">
              <button v-if="expanding" type="button" class="studioBtn btnDanger" @click="emit('stopExpand')">
                <icon-player-stop :size="13" />
                停止拓展
              </button>
              <button
                v-else
                type="button"
                class="studioBtn btnPrimary btnLg"
                :disabled="!data.premise.trim()"
                @click="emit('runExpand')"
              >
                <icon-wand :size="15" />
                {{ data.episodes.length ? "重新拓展并规划剧集" : "AI 拓展故事并规划剧集" }}
              </button>
            </div>
          </div>
        </section>

        <section
          class="cardPanel storyCard charDropCard"
          :class="{ dropActive: charDragOver && !dropTargetCharId }"
          @dragover="onCharDragOver"
          @dragleave="onCharDragLeave"
          @drop="onCharDrop"
        >
          <div class="sectionHead">
            <div class="titleGroup">
              <icon-users :size="15" />
              <strong>全剧基础人物（跨集共用）</strong>
              <span class="studioTag info num">{{ data.characters.length }} 人</span>
              <span v-if="pendingCharacters.length > 0" class="studioTag warn num">
                待配图 {{ pendingCharacters.length }}
              </span>
              <span v-else-if="data.characters.length > 0" class="studioTag accent">
                全部就绪
              </span>
            </div>
            <div class="headActions">
              <button
                v-if="pendingGeneratableCount > 0"
                type="button"
                class="studioBtn btnSm btnPrimary"
                :disabled="generatingCharacters || hasAllPendingRunning"
                title="使用 Krea2 文生图一键生成全部未配图的基础人物"
                @click="emit('generateAllStoryCharacters')"
              >
                <icon-sparkles :size="12" />
                {{ generatingCharacters ? "提交中…" : `一键生成占位人物 (${pendingGeneratableCount})` }}
              </button>
              <button
                type="button"
                class="studioBtn btnSm"
                @click="addPlaceholderChar"
              >
                <icon-plus :size="12" />
                新增占位
              </button>
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="uploading"
                @click="emit('pickStoryCharacter', null)"
              >
                <icon-photo-plus :size="12" />
                人物库添加
              </button>
              <button
                type="button"
                class="studioBtn btnSm"
                :disabled="uploading"
                @click="emit('uploadStoryCharacter', null)"
              >
                <icon-upload :size="12" />
                本地上传
              </button>
            </div>
          </div>

          <div v-if="!data.characters.length" class="emptySmallBox">
            <span class="mutedText">
              {{ charDragOver
                ? "松开鼠标添加为全剧基础人物"
                : "AI 拓展故事时会自动决定全剧需要几位基础人物并占位；之后可逐个生成，或直接选用人物库中的已有角色。也可先在此预设已有人物。" }}
            </span>
          </div>

          <div v-else class="charList">
            <article
              v-for="(char, idx) in data.characters"
              :key="char.id"
              class="charRow"
              :class="{
                placeholder: !char.baseImage,
                running: isCharRunning(char),
                failed: char.status === 'failed' && !char.baseImage,
                dropCardActive: dropTargetCharId === char.id,
              }"
              @dragover.stop="onRowDragOver(char.id, $event)"
              @dragleave.stop="onRowDragLeave(char.id, $event)"
              @drop.stop="onRowDrop(char.id, $event)"
            >
              <div
                class="charMiniThumb"
                :class="{ clickable: Boolean(char.baseImage) }"
                @click="char.baseImage && openAssetLightbox(char.baseImage, `基础人物 · ${char.name || `角色 ${idx + 1}`}`, char.imageVersion || undefined)"
              >
                <img
                  v-if="char.baseImage"
                  :src="resolveImageSourceUrl(story, char.baseImage, String(char.imageVersion || ''))"
                  :alt="char.name"
                />
                <div v-else class="thumbPlaceholder">
                  <icon-user :size="18" class="mutedIcon" />
                  <span class="thumbStatusText">{{ charThumbHint(char) }}</span>
                </div>
                <span class="num idxTag">{{ idx + 1 }}</span>
                <span v-if="char.baseImage && isCharRunning(char)" class="thumbRunningMask">重绘中</span>
              </div>
              <div class="charFields">
                <div class="charTopLine">
                  <input
                    :value="char.name"
                    class="studioInput charNameInput"
                    maxlength="40"
                    placeholder="角色名"
                    @input="updateChar(char.id, 'name', ($event.target as HTMLInputElement).value)"
                  />
                  <span v-if="charStatusBadge(char)" class="studioTag" :class="charStatusBadge(char)!.cls">
                    {{ charStatusBadge(char)!.label }}
                  </span>
                  <button
                    type="button"
                    class="studioBtn btnSm"
                    :class="{ btnPrimary: !char.baseImage }"
                    :disabled="generatingCharacters || isCharRunning(char) || !char.portraitPrompt?.trim()"
                    :title="char.portraitPrompt?.trim() ? '使用 Krea2 文生图生成该基础人物肖像' : '请先在下方填写基础肖像提示词'"
                    @click="emit('generateStoryCharacter', char.id)"
                  >
                    <icon-wand :size="12" />
                    {{ isCharRunning(char) ? "生成中" : char.baseImage ? "重新生成" : "生成人物" }}
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    :disabled="uploading"
                    title="从当前人物库或 Toonflow 素材库选择已有人物"
                    @click="emit('pickStoryCharacter', char.id)"
                  >
                    {{ char.baseImage ? "换库图" : "库中选用" }}
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    :disabled="uploading"
                    @click="emit('uploadStoryCharacter', char.id)"
                  >
                    {{ char.baseImage ? "换本地" : "上传图" }}
                  </button>
                  <button
                    v-if="char.baseImage"
                    type="button"
                    class="studioBtn btnSm btnGhost"
                    :title="isPromptExpanded(char) ? '收起人像生成提示词' : '编辑人像生成提示词'"
                    @click="togglePromptEditor(char.id)"
                  >
                    {{ isPromptExpanded(char) ? "收起词" : "人像词" }}
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    title="移除角色"
                    @click="removeChar(char.id)"
                  >
                    <icon-trash :size="12" />
                  </button>
                </div>
                <input
                  :value="char.description"
                  class="studioInput charDescInput"
                  maxlength="200"
                  placeholder="可选：年龄、身份、性格或外貌特征（AI 规划剧集与换装时会参考）"
                  @input="updateChar(char.id, 'description', ($event.target as HTMLInputElement).value)"
                />
                <textarea
                  v-if="isPromptExpanded(char)"
                  :value="char.portraitPrompt || ''"
                  class="studioTextarea charPromptInput"
                  rows="2"
                  maxlength="1600"
                  placeholder="Krea2 基础人物肖像生成提示词（生成故事时自动给出，可直接点「生成人物」或改写后生成；若从人物库选用则无需生成）"
                  @input="updateChar(char.id, 'portraitPrompt', ($event.target as HTMLTextAreaElement).value)"
                />
                <span v-if="charErrorText(char)" class="errorText charErrorText">
                  {{ charErrorText(char) }}
                </span>
              </div>
            </article>
          </div>
        </section>

        <section class="cardPanel storyCard">
          <div class="sectionHead">
            <div class="titleGroup">
              <icon-sparkles :size="15" />
              <strong>全剧共享资产库（自动跨集复用）</strong>
              <span class="studioTag accent num">定妆 {{ data.sharedLooks.length }}</span>
              <span class="studioTag info num">场景 {{ data.sharedScenes.length }}</span>
            </div>
          </div>

          <span class="mutedText sharedDesc">
            任意剧集生成或替换的「人物换装定妆照」和「固定场景空镜」会自动沉淀在此；后续剧集 AI 拆解分镜时自动优先复用已有图片，保证整部故事的服装与场景高度一致。
          </span>

          <div v-if="!data.sharedLooks.length && !data.sharedScenes.length" class="emptySmallBox">
            <span class="mutedText">尚无已沉淀的共享定妆照或固定场景。完成第 1 集的「定妆与定景」后会自动出现在这里。</span>
          </div>

          <div v-else class="sharedAssetGrid">
            <div
              v-for="look in data.sharedLooks"
              :key="look.id"
              class="sharedAssetTile"
              @click="openAssetLightbox(look.image, `共享定妆 · ${charName(look.characterId)} - ${look.name}`, look.updatedAt)"
            >
              <img
                v-if="look.image"
                :src="resolveImageSourceUrl(story, look.image, String(look.updatedAt || ''))"
                :alt="look.name"
              />
              <div v-else class="tileEmpty">待出图</div>
              <span class="tileTypeBadge lookBadge">定妆</span>
              <button
                type="button"
                class="tileRemoveBtn"
                title="从共享库移除（不影响已生成文件）"
                @click.stop="removeSharedLook(look.id)"
              >
                <icon-x :size="11" />
              </button>
              <div class="tileCaption">
                <strong>{{ charName(look.characterId) }}·{{ look.name }}</strong>
              </div>
            </div>

            <div
              v-for="scene in data.sharedScenes"
              :key="scene.id"
              class="sharedAssetTile"
              @click="openAssetLightbox(scene.image, `共享场景 · ${scene.name}`, scene.updatedAt)"
            >
              <img
                v-if="scene.image"
                :src="resolveImageSourceUrl(story, scene.image, String(scene.updatedAt || ''))"
                :alt="scene.name"
              />
              <div v-else class="tileEmpty">待出图</div>
              <span class="tileTypeBadge sceneBadge">场景</span>
              <button
                type="button"
                class="tileRemoveBtn"
                title="从共享库移除（不影响已生成文件）"
                @click.stop="removeSharedScene(scene.id)"
              >
                <icon-x :size="11" />
              </button>
              <div class="tileCaption">
                <strong>{{ scene.name }}</strong>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="storyEpisodesCol">
        <section v-if="data.outline.trim() || data.episodes.length > 0" class="cardPanel storyCard">
          <div class="sectionHead">
            <div class="titleGroup">
              <strong>2. 拓展后的完整故事大纲</strong>
              <span class="mutedText num">{{ data.outline.length }} 字</span>
            </div>
          </div>
          <textarea
            :value="data.outline"
            class="studioTextarea outlineArea"
            rows="4"
            placeholder="AI 拓展后的完整故事总大纲（可手动润色，重写单集和各集拆镜都会参考此大纲）…"
            @input="updateData({ outline: ($event.target as HTMLTextAreaElement).value })"
          />
        </section>

        <section class="cardPanel storyCard episodesSection">
          <div class="sectionHead">
            <div class="titleGroup">
              <strong>3. 剧集规划与分集制作</strong>
              <span class="studioTag accent num">{{ data.episodes.length }} 集</span>
              <span class="mutedText">每集均可按「策划 ➔ 定妆定景 ➔ 分镜 ➔ 视频」独立制作</span>
            </div>
            <div class="headActions">
              <button type="button" class="studioBtn btnSm" @click="addManualEpisode">
                <icon-plus :size="13" />
                手动新增一集
              </button>
            </div>
          </div>

          <div v-if="!data.episodes.length" class="emptyEpisodesBox">
            <strong>还没有规划剧集</strong>
            <span class="mutedText">
              在左侧填写简单故事想法后点击「AI 拓展故事并规划剧集」，AI 将自动拓展完整剧情并拆出多个连续剧集；也可以点击右上角手动添加剧集。
            </span>
          </div>

          <div v-else class="episodeList">
            <article
              v-for="(ep, idx) in data.episodes"
              :key="ep.id"
              class="episodeCard"
              :class="{ completed: Boolean(episodeBestVideo(ep)) }"
            >
              <div class="episodeHead">
                <span class="studioTag accent num epNumTag">第 {{ String(idx + 1).padStart(2, "0") }} 集</span>
                <input
                  :value="ep.title"
                  class="studioInput epTitleInput"
                  maxlength="48"
                  placeholder="本集标题"
                  @input="updateEpisode(ep.id, { title: ($event.target as HTMLInputElement).value })"
                />
                <span class="studioTag" :class="episodeStatusMeta(ep).cls">
                  {{ episodeStatusMeta(ep).label }}
                </span>

                <aiModelBindingPicker
                  variant="badge"
                  :modelValue="ep.aiBinding"
                  :parentBinding="data.aiBinding"
                  :globalConfig="bootstrap?.aiConfig"
                  :globalReady="bootstrap?.aiKeyConfigured"
                  :title="`第 ${String(idx + 1).padStart(2, '0')} 集 AI 模型`"
                  subtitle="仅覆盖本集的剧情重写、分镜策划、视频统筹、提示词与 AI 质检"
                  inheritSourceName="本故事"
                  inheritTag="跟随本剧"
                  overrideTag="本集指定"
                  @update:modelValue="val => updateEpisode(ep.id, { aiBinding: val })"
                />

                <div class="epOrderOps">
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="idx === 0"
                    title="上移剧集"
                    @click="moveEpisode(idx, -1)"
                  >
                    <icon-arrow-up :size="13" />
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    :disabled="idx === data.episodes.length - 1"
                    title="下移剧集"
                    @click="moveEpisode(idx, 1)"
                  >
                    <icon-arrow-down :size="13" />
                  </button>
                  <button
                    type="button"
                    class="studioBtn btnSm btnIcon btnGhost"
                    title="删除剧集规划"
                    @click="removeEpisode(ep.id)"
                  >
                    <icon-trash :size="13" />
                  </button>
                </div>
              </div>

              <textarea
                :value="ep.synopsis"
                class="studioTextarea epSynopsisInput"
                rows="4"
                placeholder="输入本集详细剧情脚本（场景、服装变化、动作事件、关键情绪与台词）…"
                @input="updateEpisode(ep.id, { synopsis: ($event.target as HTMLTextAreaElement).value })"
              />

              <div class="epSubRow">
                <span class="mutedText subLabel">前后衔接</span>
                <input
                  :value="ep.continuityNote"
                  class="studioInput epContinuityInput"
                  maxlength="300"
                  placeholder="本集承上启下的连贯要点与结尾悬念…"
                  @input="updateEpisode(ep.id, { continuityNote: ($event.target as HTMLInputElement).value })"
                />
                <label class="epShotsField" title="进入本集拆镜时的建议分镜数">
                  <span class="mutedText">建议</span>
                  <input
                    :value="ep.suggestedShots"
                    class="studioInput num epShotsInput"
                    type="number"
                    min="2"
                    max="20"
                    @input="onEpisodeShotsInput(ep.id, $event)"
                  />
                  <span class="mutedText">镜</span>
                </label>
              </div>

              <div class="episodeFoot">
                <div class="epProgressInfo">
                  <span v-if="episodePipeline(ep)" class="mutedText num">
                    {{ episodeDetailStats(ep) }}
                  </span>
                  <span v-else class="mutedText">尚未开始制作，点击右侧进入本集流水线</span>
                </div>

                <div class="epActionBtns">
                  <button
                    type="button"
                    class="studioBtn btnSm"
                    :disabled="rewritingEpisodeId === ep.id || expanding"
                    @click="emit('rewriteEpisode', ep.id)"
                  >
                    <icon-wand :size="12" />
                    {{ rewritingEpisodeId === ep.id ? "AI 重写中…" : "AI 重写/扩写" }}
                  </button>

                  <button
                    v-if="episodeBestVideo(ep)"
                    type="button"
                    class="studioBtn btnSm"
                    @click="playEpisodeVideo(ep)"
                  >
                    <icon-player-play :size="12" />
                    播放本集成片
                  </button>

                  <button
                    type="button"
                    class="studioBtn btnSm btnPrimary"
                    :disabled="openingEpisodeId === ep.id"
                    @click="emit('openEpisode', ep.id)"
                  >
                    <icon-video :size="13" />
                    {{ openingEpisodeId === ep.id
                      ? "正在打开…"
                      : ep.pipelineId
                        ? "继续制作本集 →"
                        : "进入本集制作 →" }}
                  </button>
                </div>
              </div>
            </article>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  IconAdjustments,
  IconArrowDown,
  IconArrowUp,
  IconMovie,
  IconPhotoPlus,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRotate,
  IconSparkles,
  IconTrash,
  IconUpload,
  IconUser,
  IconUsers,
  IconVideo,
  IconWand,
  IconX,
} from "@tabler/icons-vue";
import { formatDuration, formatTime } from "../../naming";
import { storyboardStylePresets } from "../../stylePresets";
import type {
  BatchRecord,
  LightboxItem,
  PipelineAspectRatio,
  PipelineCharacter,
  PipelineImageSource,
  StoryEpisodeItem,
  VideoPipelineRecord,
  VideoStoryData,
  VideoStoryRecord,
} from "../../types";
import { useStudio } from "../../useStudio";
import aiModelBindingPicker from "../aiModelBindingPicker.vue";
import videoResult, { type VideoPlayable } from "../videoResult.vue";
import videoPostProcessBar from "./videoPostProcessBar.vue";
import {
  findEpisodeBestVideo,
  findLiveJob,
  isJobActiveStatus,
  isShotEffectiveReady,
  jobPhaseText,
  makePipelineId,
  resolveImageSourceUrl,
} from "./pipelineHelpers";

interface TheaterItem {
  key: string;
  kind: "compiled" | "episode";
  badge: string;
  filename: string;
  meta: string;
  version: number;
  playable: VideoPlayable;
}

const props = defineProps<{
  story: VideoStoryRecord;
  pipelines: VideoPipelineRecord[];
  batches: BatchRecord[];
  expanding: boolean;
  expandElapsedMs: number;
  expandError: string;
  rewritingEpisodeId: string | null;
  openingEpisodeId: string | null;
  uploading: boolean;
  generatingCharacters: boolean;
  concatting: boolean;
  concatElapsedMs: number;
  expandSystemPrompt: string;
  defaultExpandPrompt: string;
}>();

const emit = defineEmits<{
  mutate: [updater: (draft: VideoStoryData) => void];
  pickStoryCharacter: [characterId: string | null];
  uploadStoryCharacter: [characterId: string | null];
  dropStoryCharacterFiles: [files: File[], characterId: string | null];
  generateStoryCharacter: [characterId: string];
  generateAllStoryCharacters: [];
  runExpand: [];
  stopExpand: [];
  rewriteEpisode: [episodeId: string];
  openEpisode: [episodeId: string];
  concatEpisodes: [clips: { folder: string; filename: string }[]];
  stopConcatEpisodes: [];
  "update:expandSystemPrompt": [val: string];
}>();

const { bootstrap, scan, openLightbox } = useStudio();
const showExpandRule = ref(false);
const charDragOver = ref(false);
const dropTargetCharId = ref<string | null>(null);
const expandedPromptIds = ref<string[]>([]);
const selectedTheaterKey = ref("");

const data = computed(() => props.story.data);

const ratioOptions: { id: PipelineAspectRatio; label: string }[] = [
  { id: "16:9", label: "横屏 16:9" },
  { id: "9:16", label: "竖屏 9:16" },
  { id: "1:1", label: "方形 1:1" },
];

const folderOptions = computed(() => {
  const topFolders = new Map<string, number>();
  for (const entry of scan.value?.folders ?? []) {
    if (entry.folder === ".") continue;
    const top = entry.folder.split("/")[0]!;
    topFolders.set(top, (topFolders.get(top) ?? 0) + entry.files.length);
  }
  const options = [...topFolders.entries()].map(([name, count]) => ({
    value: name,
    label: `${name} (${count} 张图)`,
  }));
  options.push({ value: ".", label: "工作区根目录" });
  return options;
});

const currentStyleDesc = computed(() =>
  storyboardStylePresets.find(p => p.id === data.value.stylePresetId)?.shortDesc ?? "",
);

function episodePipeline(ep: StoryEpisodeItem): VideoPipelineRecord | null {
  if (!ep.pipelineId) return null;
  return props.pipelines.find(p => p.id === ep.pipelineId) ?? null;
}

function episodeBestVideo(ep: StoryEpisodeItem) {
  return findEpisodeBestVideo(episodePipeline(ep), props.batches);
}

const readyEpisodeVideos = computed(() => {
  const out: { ep: StoryEpisodeItem; idx: number; folder: string; filename: string; label: string; createdAt: number; durationMs: number | null }[] = [];
  data.value.episodes.forEach((ep, idx) => {
    const best = episodeBestVideo(ep);
    if (best) out.push({ ep, idx, ...best });
  });
  return out;
});

const theaterVideos = computed<TheaterItem[]>(() => {
  const items: TheaterItem[] = [];
  for (const compiled of data.value.compiledVideos) {
    items.push({
      key: `compiled:${compiled.id}`,
      kind: "compiled",
      badge: compiled.postProcessTag ? compiled.postProcessTag : `全剧合集 · ${compiled.clipCount} 集`,
      filename: compiled.filename,
      meta: `${compiled.width}×${compiled.height} · ${formatTime(compiled.createdAt)}`,
      version: compiled.createdAt,
      playable: {
        folder: compiled.folder,
        outputFile: compiled.filename,
        createdAt: compiled.createdAt,
        finishedAt: compiled.createdAt,
        durationMs: compiled.durationMs,
      },
    });
  }
  for (const entry of readyEpisodeVideos.value) {
    items.push({
      key: `ep:${entry.ep.id}`,
      kind: "episode",
      badge: `第 ${String(entry.idx + 1).padStart(2, "0")} 集 · ${entry.ep.title}`,
      filename: entry.filename,
      meta: `${entry.label} · ${formatTime(entry.createdAt)}`,
      version: entry.createdAt,
      playable: {
        folder: entry.folder,
        outputFile: entry.filename,
        createdAt: entry.createdAt,
        finishedAt: entry.createdAt,
        durationMs: entry.durationMs,
      },
    });
  }
  return items;
});

watch(theaterVideos, list => {
  if (!list.length) {
    selectedTheaterKey.value = "";
    return;
  }
  if (!selectedTheaterKey.value || !list.some(item => item.key === selectedTheaterKey.value)) {
    selectedTheaterKey.value = list[0]!.key;
  }
}, { immediate: true });

const activeTheaterItem = computed(() =>
  theaterVideos.value.find(item => item.key === selectedTheaterKey.value) ?? theaterVideos.value[0] ?? null,
);

function episodeStatusMeta(ep: StoryEpisodeItem): { label: string; cls: string } {
  const pipe = episodePipeline(ep);
  if (!pipe) return { label: "待制作", cls: "" };
  if (pipe.data.autoRun?.active) return { label: "自动运行中", cls: "info" };
  if (episodeBestVideo(ep)) return { label: "成片已完成", cls: "accent" };
  const readyShots = pipe.data.shots.filter(isShotEffectiveReady).length;
  if (pipe.data.shots.length > 0 && readyShots === pipe.data.shots.length) {
    return { label: "分镜已全出", cls: "info" };
  }
  if (readyShots > 0) return { label: `分镜 ${readyShots}/${pipe.data.shots.length}`, cls: "info" };
  if (pipe.data.shots.length > 0) return { label: `已拆镜 (${pipe.data.shots.length} 镜)`, cls: "warn" };
  return { label: "已建剧集", cls: "" };
}

function episodeDetailStats(ep: StoryEpisodeItem): string {
  const pipe = episodePipeline(ep);
  if (!pipe) return "";
  const shotsTotal = pipe.data.shots.length;
  const shotsReady = pipe.data.shots.filter(isShotEffectiveReady).length;
  const best = episodeBestVideo(ep);
  const parts = [`定妆 ${pipe.data.looks.length}`, `场景 ${pipe.data.scenes.length}`, `分镜 ${shotsReady}/${shotsTotal}`];
  if (best) parts.push(`成片：${best.filename}`);
  return parts.join(" · ");
}

function charName(charId: string): string {
  return data.value.characters.find(c => c.id === charId)?.name || "角色";
}

function updateData(patch: Partial<VideoStoryData>) {
  emit("mutate", draft => {
    Object.assign(draft, patch);
  });
}

function onEpisodeCountInput(e: Event) {
  const n = Math.min(20, Math.max(2, Math.round(Number((e.target as HTMLInputElement).value) || 4)));
  updateData({ targetEpisodeCount: n });
}

function selectStyle(presetId: string) {
  emit("mutate", draft => {
    const syncVideo = draft.videoStylePresetId === draft.stylePresetId;
    draft.stylePresetId = presetId;
    if (syncVideo) draft.videoStylePresetId = presetId;
  });
}

function updateCustomStyle(val: string) {
  emit("mutate", draft => {
    const syncVideo = draft.videoStylePresetId === "custom" && draft.videoCustomStyleText === draft.customStyleText;
    draft.customStyleText = val;
    if (syncVideo) draft.videoCustomStyleText = val;
  });
}

const pendingCharacters = computed(() =>
  data.value.characters.filter(c => !c.baseImage),
);

const pendingGeneratableCount = computed(() =>
  pendingCharacters.value.filter(c => Boolean(c.portraitPrompt?.trim())).length,
);

const hasAllPendingRunning = computed(() =>
  pendingGeneratableCount.value > 0
  && pendingCharacters.value
    .filter(c => Boolean(c.portraitPrompt?.trim()))
    .every(c => isCharRunning(c)),
);

function liveCharJob(char: PipelineCharacter) {
  return findLiveJob(props.batches, char.batchId, char.jobId);
}

function isCharRunning(char: PipelineCharacter): boolean {
  const job = liveCharJob(char);
  return isJobActiveStatus(job?.status) || char.status === "queued" || char.status === "running";
}

function charThumbHint(char: PipelineCharacter): string {
  const job = liveCharJob(char);
  if (job && isJobActiveStatus(job.status)) return jobPhaseText(job.status);
  if (char.status === "queued") return "排队中";
  if (char.status === "running") return "生成中";
  if (char.status === "failed") return "失败";
  return "待配图";
}

function charStatusBadge(char: PipelineCharacter): { label: string; cls: string } | null {
  const job = liveCharJob(char);
  if (job && isJobActiveStatus(job.status)) return { label: jobPhaseText(job.status), cls: "info" };
  if (char.status === "queued") return { label: "排队中", cls: "info" };
  if (char.status === "running") return { label: "生成中", cls: "info" };
  if (char.status === "failed") return { label: "生成失败", cls: "danger" };
  if (!char.baseImage) return { label: "占位待定", cls: "warn" };
  return null;
}

function charErrorText(char: PipelineCharacter): string {
  const job = liveCharJob(char);
  if (job?.status === "failed" && job.error) return job.error;
  return char.status === "failed" && char.error ? char.error : "";
}

function isPromptExpanded(char: PipelineCharacter): boolean {
  return !char.baseImage || expandedPromptIds.value.includes(char.id);
}

function togglePromptEditor(charId: string) {
  if (expandedPromptIds.value.includes(charId)) {
    expandedPromptIds.value = expandedPromptIds.value.filter(id => id !== charId);
  } else {
    expandedPromptIds.value = [...expandedPromptIds.value, charId];
  }
}

function addPlaceholderChar() {
  emit("mutate", draft => {
    const nextIdx = draft.characters.length + 1;
    draft.characters.push({
      id: makePipelineId("char"),
      name: `角色 ${nextIdx}`,
      description: "",
      baseImage: null,
      portraitPrompt: "",
      batchId: null,
      jobId: null,
      seed: null,
      imageVersion: null,
      status: "idle",
      error: null,
    });
  });
}

function updateChar(charId: string, field: "name" | "description" | "portraitPrompt", val: string) {
  emit("mutate", draft => {
    const target = draft.characters.find(c => c.id === charId);
    if (target) target[field] = val;
  });
}

function removeChar(charId: string) {
  emit("mutate", draft => {
    draft.characters = draft.characters.filter(c => c.id !== charId);
    draft.sharedLooks = draft.sharedLooks.filter(l => l.characterId !== charId);
  });
}

function removeSharedLook(lookId: string) {
  emit("mutate", draft => {
    draft.sharedLooks = draft.sharedLooks.filter(l => l.id !== lookId);
  });
}

function removeSharedScene(sceneId: string) {
  emit("mutate", draft => {
    draft.sharedScenes = draft.sharedScenes.filter(s => s.id !== sceneId);
  });
}

function updateEpisode(episodeId: string, patch: Partial<StoryEpisodeItem>) {
  emit("mutate", draft => {
    const target = draft.episodes.find(e => e.id === episodeId);
    if (target) Object.assign(target, patch);
  });
}

function onEpisodeShotsInput(episodeId: string, e: Event) {
  const n = Math.min(20, Math.max(2, Math.round(Number((e.target as HTMLInputElement).value) || 6)));
  updateEpisode(episodeId, { suggestedShots: n });
}

function addManualEpisode() {
  emit("mutate", draft => {
    const nextNum = draft.episodes.length + 1;
    draft.episodes.push({
      id: makePipelineId("ep"),
      episodeNumber: nextNum,
      title: `第 ${nextNum} 集`,
      synopsis: "",
      continuityNote: "",
      suggestedShots: 6,
      pipelineId: null,
    });
  });
}

function moveEpisode(idx: number, delta: -1 | 1) {
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= data.value.episodes.length) return;
  emit("mutate", draft => {
    const list = [...draft.episodes];
    [list[idx], list[nextIdx]] = [list[nextIdx]!, list[idx]!];
    list.forEach((item, i) => { item.episodeNumber = i + 1; });
    draft.episodes = list;
  });
}

function removeEpisode(episodeId: string) {
  emit("mutate", draft => {
    draft.episodes = draft.episodes.filter(e => e.id !== episodeId);
    draft.episodes.forEach((item, i) => { item.episodeNumber = i + 1; });
  });
}

function playEpisodeVideo(ep: StoryEpisodeItem) {
  selectedTheaterKey.value = `ep:${ep.id}`;
}

function handleConcatAllReady() {
  const clips = readyEpisodeVideos.value.map(item => ({
    folder: item.folder,
    filename: item.filename,
  }));
  if (clips.length >= 2) emit("concatEpisodes", clips);
}

function openAssetLightbox(source: PipelineImageSource | null, label: string, version?: number) {
  if (!source) return;
  const url = resolveImageSourceUrl(props.story, source, version ? String(version) : undefined);
  if (!url) return;
  const item: LightboxItem = {
    id: `${label}-${url}`,
    root: props.story.workspaceRoot,
    folder: source.kind === "workspace" ? source.folder : ".",
    filename: source.filename,
    url,
    label,
  };
  openLightbox([item], 0);
}

function hasFiles(e: DragEvent): boolean {
  return Boolean(e.dataTransfer?.types.includes("Files"));
}

function onCharDragOver(e: DragEvent) {
  if (props.uploading || !hasFiles(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  charDragOver.value = true;
}

function onCharDragLeave(e: DragEvent) {
  const el = e.currentTarget as HTMLElement | null;
  if (el && e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
  charDragOver.value = false;
}

function onCharDrop(e: DragEvent) {
  charDragOver.value = false;
  dropTargetCharId.value = null;
  if (props.uploading || !hasFiles(e)) return;
  e.preventDefault();
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (files.length) emit("dropStoryCharacterFiles", files, null);
}

function onRowDragOver(charId: string, e: DragEvent) {
  if (props.uploading || !hasFiles(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  charDragOver.value = false;
  dropTargetCharId.value = charId;
}

function onRowDragLeave(charId: string, e: DragEvent) {
  const el = e.currentTarget as HTMLElement | null;
  if (el && e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
  if (dropTargetCharId.value === charId) dropTargetCharId.value = null;
}

function onRowDrop(charId: string, e: DragEvent) {
  dropTargetCharId.value = null;
  charDragOver.value = false;
  if (props.uploading || !hasFiles(e)) return;
  e.preventDefault();
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (files.length) emit("dropStoryCharacterFiles", files, charId);
}
</script>

<style lang="scss" scoped>
.storyHubScroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;

  .accentIcon {
    color: var(--studioAccent);
  }

  .sectionHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;

    .titleGroup,
    .headActions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
  }

  .storyTheaterCard {
    display: flex;
    flex-direction: column;
    gap: 12px;
    border-color: var(--studioAccentRing);

    .theaterGrid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 280px;
      gap: 12px;

      @media (max-width: 1120px) {
        grid-template-columns: 1fr;
      }

      .theaterPlayerBox {
        border-radius: var(--studioRadius);
        overflow: hidden;
        background: #0f0f10;
        min-height: 240px;
        max-height: 360px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .theaterListBox {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px;
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadius);
        background: var(--studioBgElevated);
        max-height: 360px;

        .listTitle {
          font-size: 12px;
          font-weight: 600;
          color: var(--studioTextSecondary);
        }

        .listScroll {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 6px;

          .theaterListBtn {
            display: flex;
            flex-direction: column;
            gap: 3px;
            padding: 7px 8px;
            border-radius: var(--studioRadius);
            border: 1px solid var(--studioBorder);
            background: var(--studioBgSurface);
            text-align: left;
            cursor: pointer;

            &.active {
              border-color: var(--studioAccent);
              background: var(--studioAccentSoft);
            }

            .listBtnHead {
              display: flex;
              align-items: center;
              gap: 6px;
              min-width: 0;

              .listBtnName {
                font-size: 11.5px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
              }
            }

            .listBtnMeta {
              font-size: 11px;
            }
          }
        }
      }
    }
  }

  .storyMainGrid {
    display: grid;
    grid-template-columns: minmax(380px, 0.96fr) minmax(420px, 1.04fr);
    gap: 14px;
    align-items: start;

    @media (max-width: 1180px) {
      grid-template-columns: 1fr;
    }

    .storySetupCol,
    .storyEpisodesCol {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
  }

  .storyCard {
    display: flex;
    flex-direction: column;
    gap: 11px;

    &.charDropCard {
      transition: border-color 0.15s ease, background-color 0.15s ease;

      &.dropActive {
        border-color: var(--studioAccent);
        background: var(--studioAccentSoft);
      }
    }

    .specGrid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 10px;

      .epCountRow {
        display: flex;
        align-items: center;
        gap: 6px;

        .epCountInput {
          width: 60px;
          height: 29px;
        }
      }

      .folderHint {
        font-size: 11px;
        overflow-wrap: anywhere;
      }
    }

    .premiseArea {
      line-height: 1.65;
    }

    .stylePresetBox {
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding: 9px 11px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .styleHead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;

        .fieldLabelText {
          font-size: 12.5px;
          font-weight: 600;
        }
      }

      .styleChips {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
    }

    .expandRuleBox {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 9px 11px;
      border-radius: var(--studioRadius);
      border: 1px solid var(--studioBorder);
      background: var(--studioBgElevated);

      .ruleHead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;

        .fieldLabelText {
          font-size: 12.5px;
          font-weight: 600;
        }
      }

      .ruleArea {
        font-size: 12px;
      }
    }

    .expandFooter {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;

      .expandStatus {
        flex: 1;
        min-width: 180px;
        font-size: 12px;
      }

      .expandBtns {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-left: auto;
      }
    }

    .emptySmallBox,
    .emptyEpisodesBox {
      padding: 18px 14px;
      border: 1px dashed var(--studioBorderStrong);
      border-radius: var(--studioRadius);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      text-align: center;
    }

    .charList {
      display: flex;
      flex-direction: column;
      gap: 8px;

      .charRow {
        display: flex;
        gap: 10px;
        padding: 8px;
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadius);
        background: var(--studioBgElevated);
        transition: border-color 0.15s ease, background-color 0.15s ease;

        &.placeholder {
          border-style: dashed;
          border-color: var(--studioBorderStrong);
        }

        &.running {
          border-color: var(--studioInfo);
        }

        &.failed {
          border-color: var(--studioDanger);
        }

        &.dropCardActive {
          border-style: solid;
          border-color: var(--studioAccent);
          background: var(--studioAccentSoft);
        }

        .charMiniThumb {
          position: relative;
          width: 64px;
          height: 84px;
          border-radius: var(--studioRadiusSm);
          overflow: hidden;
          background: var(--studioBgImage);
          display: grid;
          place-items: center;
          flex-shrink: 0;

          &.clickable {
            cursor: pointer;
          }

          img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
          }

          .thumbPlaceholder {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 3px;
            padding: 4px;
            text-align: center;

            .thumbStatusText {
              font-size: 10px;
              color: var(--studioTextMuted);
              line-height: 1.25;
            }
          }

          .thumbRunningMask {
            position: absolute;
            left: 0;
            right: 0;
            bottom: 0;
            padding: 2px 4px;
            text-align: center;
            font-size: 10px;
            color: #ffffff;
            background: rgba(18, 18, 18, 0.72);
          }

          .mutedIcon {
            color: var(--studioTextMuted);
          }

          .idxTag {
            position: absolute;
            left: 3px;
            top: 3px;
            padding: 0 5px;
            border-radius: var(--studioRadiusSm);
            font-size: 10px;
            font-weight: 700;
            background: rgba(18, 18, 18, 0.72);
            color: #ffffff;
          }
        }

        .charFields {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 5px;

          .charTopLine {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 5px;

            .charNameInput {
              flex: 1;
              min-width: 96px;
              height: 28px;
              font-weight: 600;
            }
          }

          .charDescInput {
            height: 27px;
            font-size: 12px;
          }

          .charPromptInput {
            font-size: 11.5px;
            line-height: 1.5;
            min-height: 50px;
          }

          .charErrorText {
            font-size: 11.5px;
          }
        }
      }
    }

    .sharedDesc {
      font-size: 12px;
      line-height: 1.5;
    }

    .sharedAssetGrid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
      gap: 8px;

      .sharedAssetTile {
        position: relative;
        aspect-ratio: 4 / 5;
        border-radius: var(--studioRadius);
        overflow: hidden;
        border: 1px solid var(--studioBorder);
        background: var(--studioBgImage);
        cursor: pointer;

        img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }

        .tileEmpty {
          width: 100%;
          height: 100%;
          display: grid;
          place-items: center;
          font-size: 11px;
          color: var(--studioTextMuted);
        }

        .tileTypeBadge {
          position: absolute;
          left: 5px;
          top: 5px;
          padding: 1px 5px;
          border-radius: var(--studioRadiusSm);
          font-size: 10px;
          color: #ffffff;

          &.lookBadge { background: color-mix(in srgb, var(--studioAccent) 88%, transparent); }
          &.sceneBadge { background: color-mix(in srgb, var(--studioInfo) 88%, transparent); }
        }

        .tileRemoveBtn {
          position: absolute;
          right: 4px;
          top: 4px;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          border: 0;
          background: rgba(18, 18, 18, 0.68);
          color: #ffffff;
          display: grid;
          place-items: center;
          cursor: pointer;

          &:hover {
            background: var(--studioDanger);
          }
        }

        .tileCaption {
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          padding: 4px 6px;
          background: linear-gradient(transparent, rgba(12, 12, 12, 0.86));
          color: #ffffff;
          font-size: 11px;

          strong {
            display: block;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
        }
      }
    }

    .outlineArea {
      line-height: 1.65;
    }

    .episodeList {
      display: flex;
      flex-direction: column;
      gap: 12px;

      .episodeCard {
        padding: 12px;
        border: 1px solid var(--studioBorder);
        border-radius: var(--studioRadiusLg);
        background: var(--studioBgElevated);
        display: flex;
        flex-direction: column;
        gap: 9px;

        &.completed {
          border-color: var(--studioAccentRing);
        }

        .episodeHead {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 7px;

          .epNumTag {
            flex-shrink: 0;
          }

          .epTitleInput {
            flex: 1;
            min-width: 140px;
            height: 29px;
            font-weight: 600;
          }

          .epOrderOps {
            margin-left: auto;
            display: flex;
            align-items: center;
            gap: 2px;
          }
        }

        .epSynopsisInput {
          font-size: 12.5px;
          line-height: 1.6;
        }

        .epSubRow {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 7px;
          font-size: 12px;

          .subLabel {
            white-space: nowrap;
          }

          .epContinuityInput {
            flex: 1;
            min-width: 180px;
            height: 28px;
            font-size: 12px;
          }

          .epShotsField {
            display: inline-flex;
            align-items: center;
            gap: 4px;

            .epShotsInput {
              width: 48px;
              height: 28px;
              text-align: center;
              padding: 0 4px;
            }
          }
        }

        .episodeFoot {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;
          padding-top: 2px;

          .epProgressInfo {
            font-size: 11.5px;
          }

          .epActionBtns {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            margin-left: auto;
          }
        }
      }
    }
  }
}
</style>
