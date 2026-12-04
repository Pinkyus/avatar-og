# Crea el acceso directo "og" en el escritorio: abre el monito (si no esta) y su menu.
$app = $PSScriptRoot
$escritorio = [Environment]::GetFolderPath('Desktop')
$sh = New-Object -ComObject WScript.Shell
$lnk = $sh.CreateShortcut((Join-Path $escritorio 'og.lnk'))
$lnk.TargetPath = Join-Path $app 'node_modules\electron\dist\electron.exe'
$lnk.Arguments = '"' + $app + '" --panel'
$lnk.WorkingDirectory = $app
$lnk.IconLocation = (Join-Path $app 'icono.ico') + ',0'
$lnk.Description = 'og: prender, apagar y volumen del monito'
$lnk.Save()
Write-Output ('creado: ' + (Join-Path $escritorio 'og.lnk'))
