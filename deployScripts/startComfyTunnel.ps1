[CmdletBinding()]
param(
    [string]$sshCommand,
    [string]$keyPath = "$HOME\.ssh\toonflow-comfyui"
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
    throw "未找到 ssh。请先安装 Windows OpenSSH Client。"
}

function parseForward([string]$forward) {
    $parts = [regex]::Match(
        $forward,
        '^(?:(?<localBind>[^:]+):)?(?<localPort>[0-9]{1,5}):(?<remoteHost>[^:]+|\[[0-9a-fA-F:]+\]):(?<remotePort>[0-9]{1,5})$'
    )
    if (-not $parts.Success) {
        throw "无法解析 -L 转发参数。格式应为 localPort:remoteHost:remotePort。"
    }

    $localPort = [int]$parts.Groups["localPort"].Value
    $remotePort = [int]$parts.Groups["remotePort"].Value
    if ($localPort -lt 1 -or $localPort -gt 65535 -or $remotePort -lt 1 -or $remotePort -gt 65535) {
        throw "转发端口必须在 1 到 65535 之间。"
    }

    $localBind = $parts.Groups["localBind"].Value
    if (-not $localBind) {
        $localBind = "127.0.0.1"
    }
    [pscustomobject]@{
        localPort = $localPort
        local = "${localBind}:${localPort}"
        remote = "$($parts.Groups['remoteHost'].Value):${remotePort}"
    }
}

function parseSshCommand([string]$command) {
    $portMatch = [regex]::Match($command, '(?<!\S)-p\s+([0-9]{1,5})(?!\S)')
    $targetMatch = [regex]::Match($command, '(?<!\S)[A-Za-z0-9_][A-Za-z0-9._-]*@[A-Za-z0-9.:\[\]_-]+(?!\S)')
    if (-not $portMatch.Success -or -not $targetMatch.Success) {
        throw "无法解析 SSH 命令。例如：ssh -p 53672 root@79.112.26.222 -L 8080:localhost:8080"
    }

    $sshPort = [int]$portMatch.Groups[1].Value
    if ($sshPort -lt 1 -or $sshPort -gt 65535) {
        throw "SSH 端口必须在 1 到 65535 之间。"
    }

    $forwards = @()
    foreach ($match in [regex]::Matches($command, '(?<!\S)-L\s*(\S*)')) {
        $forward = parseForward $match.Groups[1].Value.Trim('"').Trim("'")
        if ($forwards.localPort -contains $forward.localPort) {
            throw "多个 -L 转发不能使用相同的本地端口 $($forward.localPort)。"
        }
        $forwards += $forward
    }
    if ($forwards.localPort -notcontains 8080) {
        $forwards += parseForward "8080:127.0.0.1:8080"
    }
    if ($forwards.localPort -notcontains 18190) {
        $forwards += parseForward "18190:127.0.0.1:18188"
    }

    [pscustomobject]@{
        target = $targetMatch.Value
        sshPort = $sshPort
        forwards = $forwards
    }
}

while ($true) {
    if ([string]::IsNullOrWhiteSpace($sshCommand)) {
        $sshCommand = (Read-Host "请粘贴 Vast.ai 的完整 SSH 命令").Trim()
    }

    try {
        $connection = parseSshCommand $sshCommand
        break
    } catch {
        if ($PSBoundParameters.ContainsKey("sshCommand")) {
            throw
        }
        Write-Warning $_.Exception.Message
        $sshCommand = ""
    }
}

$sshDirectory = Split-Path -Parent $keyPath
New-Item -ItemType Directory -Force -Path $sshDirectory | Out-Null

if (-not (Test-Path -LiteralPath $keyPath)) {
    Write-Host "正在生成 ED25519 密钥..."
    # 旧版 PowerShell 会丢弃空字符串，需显式传递一对引号。
    $emptyPassphrase = if ($PSNativeCommandArgumentPassing -in "Standard", "Windows") { "" } else { '""' }
    & ssh-keygen -t ed25519 -f $keyPath -N $emptyPassphrase -C "toonflow-comfyui"
    if ($LASTEXITCODE -ne 0) {
        throw "ssh-keygen 生成密钥失败，退出代码 $LASTEXITCODE。"
    }
}

$publicKeyPath = "$keyPath.pub"
if (-not (Test-Path -LiteralPath $publicKeyPath)) {
    throw "找不到公钥文件 $publicKeyPath"
}

Write-Host ""
Write-Host "请确认已将以下整行公钥添加到当前 Vast.ai 实例的 SSH Keys：" -ForegroundColor Yellow
Get-Content -LiteralPath $publicKeyPath
Write-Host ""

$sshArgs = @(
    "-N", "-T",
    "-i", $keyPath,
    "-o", "IdentitiesOnly=yes",
    "-o", "PreferredAuthentications=publickey",
    "-o", "ExitOnForwardFailure=yes",
    "-o", "ServerAliveInterval=30",
    "-o", "ServerAliveCountMax=3"
)

Write-Host "正在连接 $($connection.target)（SSH 端口 $($connection.sshPort)）"
foreach ($forward in $connection.forwards) {
    $existing = Get-NetTCPConnection -LocalPort $forward.localPort -State Listen -ErrorAction SilentlyContinue
    if ($existing) {
        throw "本地端口 $($forward.localPort) 已被进程 $($existing[0].OwningProcess) 占用。"
    }

    Write-Host "http://$($forward.local)/ → 远端 $($forward.remote)"
    $sshArgs += @("-L", "$($forward.local):$($forward.remote)")
}

$sshArgs += @("-p", $connection.sshPort, $connection.target)
Write-Host "按 Ctrl+C 停止。"

& ssh @sshArgs

if ($LASTEXITCODE -ne 0) {
    throw "SSH 隧道已退出，代码 $LASTEXITCODE。若提示 Permission denied，请将上方整行公钥添加到当前 Vast.ai 实例后重试。"
}
