<#
.SYNOPSIS
  生成工作台用的自签名证书（含 IP SAN），导出为 PFX。

.DESCRIPTION
  默认写入 data/certs/workbench.pfx，密码 workbench。
  证书自动包含 localhost / 127.0.0.1 / 本机所有 IPv4 地址，方便同网段其他机器通过 IP 访问。
  生成的 .cer 可双击导入「受信任的根证书颁发机构」，消掉浏览器地址栏的证书告警。

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/make-cert.ps1
  powershell -ExecutionPolicy Bypass -File scripts/make-cert.ps1 -Password 'MyPass123' -Years 5
  powershell -ExecutionPolicy Bypass -File scripts/make-cert.ps1 -ExtraHosts 192.168.1.50,workbench.lan
#>
param(
  [string]$CommonName = 'TesterWorkBench',
  [int]$Years = 3,
  [string]$Password = 'workbench',
  [string]$OutDir = (Join-Path (Split-Path -Parent $PSScriptRoot) 'data\certs'),
  [string[]]$ExtraHosts = @()
)

$ErrorActionPreference = 'Stop'

# 1. 收集 SAN：DNS 名与 IP 分开
$dns = [System.Collections.Generic.List[string]]::new()
$ips = [System.Collections.Generic.List[string]]::new()
foreach ($h in @('localhost') + $ExtraHosts) {
  if ([string]::IsNullOrWhiteSpace($h)) { continue }
  if ($h -match '^\d{1,3}(\.\d{1,3}){3}$') { if (-not $ips.Contains($h)) { $ips.Add($h) } }
  elseif (-not $dns.Contains($h)) { $dns.Add($h) }
}
foreach ($addr in (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -ne '0.0.0.0' -and $_.IPAddress -notlike '169.254.*' } |
    Select-Object -ExpandProperty IPAddress)) {
  if (-not $ips.Contains($addr)) { $ips.Add($addr) }
}
if ($ips.Count -eq 0) { $ips.Add('127.0.0.1') }

$sanParts = @()
if ($dns.Count) { $sanParts += "dns=$($dns -join '&dns=')" }
if ($ips.Count) { $sanParts += "ipaddress=$($ips -join '&ipaddress=')" }
$san = $sanParts -join '&'

Write-Host "证书名称   : $CommonName"
Write-Host "DNS 名称   : $($dns -join ', ')"
Write-Host "IP 地址    : $($ips -join ', ')"
Write-Host "有效期     : $Years 年"
Write-Host "输出目录   : $OutDir"

# 2. 生成证书（SAN 统一走扩展：DNS 与 IP 都写在 2.5.29.17 里）
$cert = New-SelfSignedCertificate `
  -Subject "CN=$CommonName" `
  -TextExtension @("2.5.29.17={text}$san", '2.5.29.19={text}CA=false', '2.5.29.37={text}1.3.6.1.5.5.7.3.1') `
  -KeyAlgorithm RSA `
  -KeyLength 2048 `
  -KeyExportPolicy Exportable `
  -KeyUsage DigitalSignature, KeyEncipherment `
  -NotAfter (Get-Date).AddYears($Years) `
  -CertStoreLocation 'Cert:\CurrentUser\My'

if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }

$pfxPath = Join-Path $OutDir 'workbench.pfx'
$cerPath = Join-Path $OutDir 'workbench.cer'
$secure = ConvertTo-SecureString -String $Password -AsPlainText -Force

Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $secure | Out-Null
Export-Certificate -Cert $cert -FilePath $cerPath -Type CERT | Out-Null
# 私钥留在证书存储里方便续期，但把本机个人存储里的旧证书清掉，避免越积越多
Remove-Item -Path ("Cert:\CurrentUser\My\" + $cert.Thumbprint) -Force -ErrorAction SilentlyContinue

Write-Host ''
Write-Host '已生成：'
Write-Host "  PFX : $pfxPath  （密码：$Password）"
Write-Host "  CER : $cerPath  （可导入「受信任的根证书颁发机构」）"
Write-Host ''
Write-Host '下一步：'
Write-Host '  1) 导入信任（可选，消掉浏览器告警）：'
Write-Host "     Import-Certificate -FilePath '$cerPath' -CertStoreLocation 'Cert:\CurrentUser\Root'"
Write-Host '  2) 把下面这段写进 server.config.json（已有配置就合并 tls 节点）：'
Write-Host ''
Write-Host '     "tls": {'
Write-Host '       "enabled": true,'
Write-Host '       "pfx": "data/certs/workbench.pfx",'
Write-Host ("       " + '"passphrase": "' + $Password + '",')
Write-Host '       "port": 5443,'
Write-Host '       "redirectPort": 5000,'
Write-Host '       "redirect": true'
Write-Host '     }'
Write-Host ''
Write-Host '  3) 启动：npm run start:https'
Write-Host '     访问 https://localhost:5443 ，HTTP 5000 会自动 301 跳过去。'
