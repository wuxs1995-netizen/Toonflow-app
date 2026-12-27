import { ref, type Ref } from "vue";
import { ElMessageBox } from "element-plus";
import { studioApi } from "./api";
import { useStudio } from "./useStudio";

export interface TrashTarget {
  folder: string;
  filename: string;
}

interface TrashedFile extends TrashTarget {
  trashName: string;
}

function pathOf({ folder, filename }: TrashTarget): string {
  return folder === "." ? filename : `${folder}/${filename}`;
}

export function useTrashFiles(selected: Ref<Set<string>>, selectionKey: keyof TrashTarget) {
  const { currentRoot, refreshWorkspace, refreshInbox, pushToast } = useStudio();
  const deleting = ref(false);

  async function restoreFiles(root: string, pending: TrashedFile[]) {
    let firstError = "";
    for (const file of pending.splice(0)) {
      try {
        await studioApi.fileOp({ root, op: "restore", ...file });
      } catch (error) {
        pending.push(file);
        firstError ||= `${pathOf(file)}：${error instanceof Error ? error.message : String(error)}`;
      }
    }
    await Promise.all([refreshWorkspace(), refreshInbox()]);
    if (pending.length) throw new Error(`${pending.length} 张未恢复。${firstError}`);
  }

  async function trashFiles(files: TrashTarget[]) {
    const root = currentRoot.value;
    if (deleting.value || !root || !files.length) return;
    const preview = files.slice(0, 6).map(pathOf).join("\n");
    const more = files.length > 6 ? `\n另有 ${files.length - 6} 张` : "";
    const confirmed = await ElMessageBox.confirm(
      `确定将这 ${files.length} 张图片移入工作区回收站？\n${preview}${more}\n\n保留目录和其他文件。撤回仅恢复图片，不恢复生成记录。`,
      "移入回收站",
      { confirmButtonText: "移入回收站", cancelButtonText: "取消", type: "warning" },
    ).then(() => true, () => false);
    if (!confirmed) return;

    deleting.value = true;
    const moved: TrashedFile[] = [];
    let firstError = "";
    try {
      for (const { folder, filename } of files) {
        try {
          const { trashName } = await studioApi.fileOp({ root, op: "delete", folder, filename });
          if (!trashName) throw new Error("未收到回收站文件名");
          moved.push({ folder, filename, trashName });
        } catch (error) {
          firstError ||= `${pathOf({ folder, filename })}：${error instanceof Error ? error.message : String(error)}`;
        }
      }
      const next = new Set(selected.value);
      for (const file of moved) next.delete(file[selectionKey]);
      selected.value = next;
      await Promise.all([refreshWorkspace(), refreshInbox()]);
      const failed = files.length - moved.length;
      pushToast({
        kind: failed ? "error" : "info",
        text: `已移入回收站 ${moved.length} 张${failed ? `，${failed} 张失败。${firstError}` : ""}`,
        undo: moved.length ? { label: "撤回", action: () => restoreFiles(root, moved) } : undefined,
      });
    } finally {
      deleting.value = false;
    }
  }

  return { deleting, trashFiles };
}
