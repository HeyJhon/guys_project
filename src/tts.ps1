# Genera un WAV con la voz de Windows (System.Speech, sin internet).
# Uso: tts.ps1 -List                         -> lista voces "Nombre|Cultura"
#      tts.ps1 -TextB64 <base64> -Out <wav> [-Voice <nombre>] [-Rate <n>]
param(
  [switch]$List,
  [string]$TextB64,
  [string]$Out,
  [string]$Voice = '',
  [int]$Rate = 0
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  if ($List) {
    $s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { "$($_.VoiceInfo.Name)|$($_.VoiceInfo.Culture)" }
    exit 0
  }
  $text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($TextB64))
  if ($Voice) { $s.SelectVoice($Voice) }
  $s.Rate = $Rate
  $s.SetOutputToWaveFile($Out)
  $s.Speak($text)
} finally {
  $s.Dispose()
}
