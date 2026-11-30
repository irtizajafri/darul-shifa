# Direct printing (HMS, 2026-11-24): prints one slip image on a named printer
# with no dialog. Called by print.service.js on the server (Windows).
#   -Image    PNG made from the slip's HTML
#   -Printer  printer name as this PC sees it, e.g. \\RECEPTION1\THERMAL
#   -WidthMm  the slip's width on paper (80 thermal; the slip's own width normal)
#   -MarginMm the slip's page margin (its @page margin), kept on every side
#   -PaperA4  1 = the form asks for A4 portrait (CRF / ECG / Emergency): use
#             the printer's A4 paper, as the browser did
#   -Thermal  1 = roll paper: ask for one page as long as the slip
#   -ShareHost / -ShareUser  the counter's print user (counter-printers); its
#             password comes in the HMS_SHARE_PASS environment variable (not on
#             the command line). The HMS backend runs as a service (Session 0),
#             which can't see credentials saved with cmdkey, so the connection
#             to the counter is opened here, in the backend's own session.
#   -JobName  the job's own name in the print queue (HMS …), to follow it
#   -WaitSec  how long the job may stay in the queue before it counts as stuck
# Normal paper: the slip is centred across the sheet at its real size (made
# smaller only if the sheet is narrower), like the browser printed it.
# Long images go onto as many pages as needed.
#
# Printed or not — checked, never assumed (owner's server, 30-Nov-2026: jobs
# sat in the queue as "Error, Printing, Retained" for 10 hours while every
# slip said "printed"). After printing, the job is followed in the queue:
#   - it leaves the queue (or shows Printed)          -> exit 0
#   - Error / Offline / Paper out / Blocked / needs
#     attention, or still there after -WaitSec        -> the job is removed
#                                                        (so it can't block
#                                                        the queue), exit 1
# Before printing, HMS jobs already stuck on this printer (in error, or older
# than 3 minutes) are removed — a bad job must not hold up every slip behind
# it. Other programs' jobs are never touched.
# Exit codes: 0 printed; 1 failed after the job reached the queue (not tried
# again — part of it may have printed); 2 failed before anything was sent
# (safe to try again). The reason goes to stderr.
param(
  [Parameter(Mandatory = $true)][string]$Image,
  [Parameter(Mandatory = $true)][string]$Printer,
  [double]$WidthMm = 80,
  [double]$MarginMm = 0,
  [int]$PaperA4 = 0,
  [int]$Thermal = 0,
  [string]$ShareHost = '',
  [string]$ShareUser = '',
  [string]$JobName = 'Darul Shifa HMS',
  [int]$WaitSec = 30
)
$SharePass = $env:HMS_SHARE_PASS

function Connect-Share([bool]$Fresh) {
  if (-not ($ShareHost -and $ShareUser -and $SharePass)) { return }
  # net.exe writes to stderr when it fails; that must not stop the script.
  $ErrorActionPreference = 'Continue'
  $ipc = '\\' + $ShareHost + '\IPC$'
  $who = '/user:' + $ShareHost + '\' + $ShareUser
  if ($Fresh) { & net.exe use $ipc /delete /y 2>&1 | Out-Null }
  & net.exe use $ipc $SharePass $who /persistent:no 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    # An old connection with other credentials: drop it and connect again.
    & net.exe use $ipc /delete /y 2>&1 | Out-Null
    & net.exe use $ipc $SharePass $who /persistent:no 2>&1 | Out-Null
  }
}

# Win32_PrintJob.StatusMask bits: 2 Error, 32 Offline, 64 Paper out,
# 512 Blocked, 1024 User intervention needed; 128 Printed.
$ERR_MASK = 2 + 32 + 64 + 512 + 1024
$PRINTED_MASK = 128

# This printer's jobs (Win32_PrintJob.Name is "<printer>, <job id>").
function Get-PrinterJobs {
  $prefix = $Printer + ','
  $all = Get-WmiObject -Class Win32_PrintJob -ErrorAction SilentlyContinue
  return @($all | Where-Object { $_ -and $_.Name -and $_.Name.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase) })
}
function Get-MyJobs { return @(Get-PrinterJobs | Where-Object { $_.Document -eq $JobName }) }
function Remove-PrintJob($job) { try { $null = $job.Delete() } catch { } }
function Test-HmsJob($job) { return (($job.Document -eq 'Darul Shifa HMS') -or ($job.Document -like 'HMS *')) }
function Get-JobAgeSec($job) {
  try { return ((Get-Date) - [System.Management.ManagementDateTimeConverter]::ToDateTime($job.TimeSubmitted)).TotalSeconds } catch { return 0 }
}

$ErrorActionPreference = 'Stop'
$script:code = 0
try {
  Connect-Share $false

  # A stuck HMS job at the head holds every slip behind it: remove ours that
  # are in error, or older than 3 minutes (a slip prints in seconds).
  foreach ($old in @(Get-PrinterJobs)) {
    $inError = ((([int]$old.StatusMask) -band $ERR_MASK) -ne 0)
    $tooOld = ((Get-JobAgeSec $old) -gt 180)
    if ((Test-HmsJob $old) -and ($inError -or $tooOld)) {
      Remove-PrintJob $old
    }
  }

  Add-Type -AssemblyName System.Drawing
  $img = [System.Drawing.Image]::FromFile($Image)
  try {
    $doc = New-Object System.Drawing.Printing.PrintDocument
    $doc.PrinterSettings.PrinterName = $Printer
    # Not reachable now: connect to the counter again and look once more (twice).
    $tries = 0
    while (-not $doc.PrinterSettings.IsValid) {
      $tries++
      if ($tries -gt 2) { $script:code = 2; throw "Printer tak raasta nahi mila: $Printer" }
      Connect-Share $true
      Start-Sleep -Milliseconds 800
      $doc.PrinterSettings.PrinterName = $Printer
    }
    $doc.DocumentName = $JobName
    # No "Printing page 1..." window on the server.
    $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController

    # Size on paper in hundredths of an inch; the height keeps the image's ratio.
    $script:w = [int][Math]::Round($WidthMm / 25.4 * 100)
    $script:h = [int][Math]::Ceiling($script:w * $img.Height / $img.Width)
    if ($Thermal -eq 1) {
      $doc.DefaultPageSettings.PaperSize = New-Object System.Drawing.Printing.PaperSize('HMS Slip', $script:w, ($script:h + 20))
    }
    if ($PaperA4 -eq 1) {
      $a4 = $doc.PrinterSettings.PaperSizes | Where-Object { $_.Kind -eq [System.Drawing.Printing.PaperKind]::A4 } | Select-Object -First 1
      if ($a4) { $doc.DefaultPageSettings.PaperSize = $a4 }
      $doc.DefaultPageSettings.Landscape = $false
    }
    $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
    $script:done = 0
    $script:img = $img
    $script:m = [Math]::Round($MarginMm / 25.4 * 100)
    $script:thermal = ($Thermal -eq 1)

    $doc.add_PrintPage({
      param($sender, $e)
      $g = $e.Graphics
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      # Drawing starts at the printable corner; step back by the hard margins
      # so the slip sits at the paper's corner, as the browser printed it.
      $hx = [double]$e.PageSettings.HardMarginX
      $hy = [double]$e.PageSettings.HardMarginY
      $pageW = [double]$e.PageBounds.Width
      $pageH = [double]$e.PageBounds.Height
      if ($pageW -le 0) { $pageW = $script:w }
      if ($pageH -le 0) { $pageH = $script:h }
      if ($script:thermal) {
        $k = 1.0
        $x = 0.0
        $y = 0.0
        $roomH = $pageH
      } else {
        # Centred across the sheet inside the margin; smaller only if it doesn't fit.
        $roomW = $pageW - 2 * $script:m
        $k = [Math]::Min(1.0, $roomW / $script:w)
        $x = $script:m + ($roomW - $script:w * $k) / 2
        $y = [double]$script:m
        $roomH = ($pageH - 2 * $script:m) / $k
      }
      # Height of the slip (at its real size) that goes on this page.
      $slice = [Math]::Min($roomH, $script:h - $script:done)
      $sy = [double]$script:done / $script:h * $script:img.Height
      $sh = [double]$slice / $script:h * $script:img.Height
      $dest = New-Object System.Drawing.RectangleF(($x - $hx), ($y - $hy), ($script:w * $k), ($slice * $k))
      $src = New-Object System.Drawing.RectangleF(0, $sy, $script:img.Width, $sh)
      $g.DrawImage($script:img, $dest, $src, [System.Drawing.GraphicsUnit]::Pixel)
      $script:done += $slice
      $e.HasMorePages = ($script:done -lt ($script:h - 2))
    })
    $doc.Print()
  } finally {
    $img.Dispose()
  }

  # Follow the job until it has left the queue.
  $clock = [System.Diagnostics.Stopwatch]::StartNew()
  while ($true) {
    $mine = @(Get-MyJobs)
    if ($mine.Count -eq 0) { break }
    $job = $mine[0]
    $mask = [int]$job.StatusMask
    if ((($mask -band $PRINTED_MASK)) -ne 0) { break }
    if ((($mask -band $ERR_MASK)) -ne 0) {
      $st = [string]$job.JobStatus
      Remove-PrintJob $job
      $script:code = 1
      throw "Printer ne error diya ($st) - job queue se hata diya, kaghaz nahi nikla"
    }
    if ($clock.Elapsed.TotalSeconds -gt $WaitSec) {
      $ahead = @(Get-PrinterJobs | Where-Object { $_.Document -ne $JobName }).Count
      Remove-PrintJob $job
      $script:code = 1
      $why = "Printer ne $WaitSec second me nahi chhapa - job queue me phansa tha, hata diya"
      if ($ahead -gt 0) { $why = $why + " (queue me $ahead aur job aage phanse hain)" }
      throw $why
    }
    Start-Sleep -Milliseconds 500
  }
  [Console]::Out.WriteLine('OK ' + [int]$clock.Elapsed.TotalMilliseconds)
  exit 0
} catch {
  $msg = $_.Exception.Message
  if ($script:code -eq 0) {
    # Failed somewhere along the way: if the job reached the queue, remove it
    # (no retry — part of it may have printed); if not, it's safe to try again.
    $left = @(Get-MyJobs)
    if ($left.Count -gt 0) {
      foreach ($j in $left) { Remove-PrintJob $j }
      $script:code = 1
    } else {
      $script:code = 2
    }
  }
  [Console]::Error.WriteLine($msg)
  exit $script:code
}
