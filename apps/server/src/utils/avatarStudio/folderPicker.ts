import { execFile } from "node:child_process";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";

const runFile = promisify(execFile);
let picking = false;

const windowsScript = `
  $ErrorActionPreference = 'Stop'
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.Application]::EnableVisualStyles()
  $owner = [System.Windows.Forms.Form]::new()
  $dialog = [System.Windows.Forms.FolderBrowserDialog]::new()
  try {
    $owner.ShowInTaskbar = $false
    $owner.TopMost = $true
    $owner.Opacity = 0
    $owner.StartPosition = 'CenterScreen'
    $owner.Show()
    $owner.Activate()

    $dialog.Description = '选择人物资源文件夹'
    $dialog.SelectedPath = $env:STUDIO_PICKER_INITIAL_DIR
    $result = $dialog.ShowDialog($owner)
    if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
      $value = $dialog.SelectedPath
    } elseif ($result -eq [System.Windows.Forms.DialogResult]::Cancel) {
      $value = 'cancel'
    } else {
      throw 'Unexpected dialog result'
    }

    $bytes = [Text.Encoding]::UTF8.GetBytes($value)
    [Console]::OpenStandardOutput().Write($bytes, 0, $bytes.Length)
  } finally {
    $dialog.Dispose()
    $owner.Dispose()
  }
`;

const macScript = `try
  return POSIX path of (choose folder with prompt "选择人物资源文件夹")
on error number -128
  return "cancel"
end try`;

export async function pickFolder(initialDir?: string): Promise<string | null> {
  if (picking) throw Object.assign(new Error("文件夹选择窗口已打开，请先完成选择或取消"), { status: 409 });
  if (process.platform !== "win32" && process.platform !== "darwin") {
    throw Object.assign(new Error("当前系统不支持弹窗选择文件夹，请直接粘贴文件夹路径"), { status: 400 });
  }

  picking = true;
  try {
    if (process.platform === "win32") {
      const powershell = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      const env: NodeJS.ProcessEnv = { ...process.env, STUDIO_PICKER_INITIAL_DIR: initialDir ?? "" };
      delete env.PSModulePath;
      const { stdout } = await runFile(powershell, [
        "-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", Buffer.from(windowsScript, "utf16le").toString("base64"),
      ], { windowsHide: true, env });
      if (stdout === "cancel") return null;
      if (isAbsolute(stdout)) return stdout;
    } else {
      const { stdout } = await runFile("/usr/bin/osascript", ["-e", macScript]);
      const trimmed = stdout.replace(/\r?\n$/, "");
      if (trimmed === "cancel" || !trimmed) return null;
      if (isAbsolute(trimmed)) return trimmed;
    }
  } catch {
    // 避免将系统脚本错误细节暴露给前端
  } finally {
    picking = false;
  }
  throw Object.assign(new Error("无法通过系统窗口选择文件夹，请直接粘贴文件夹路径"), { status: 500 });
}
