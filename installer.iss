[Setup]
AppName=Audio Recorder
AppVersion=1.0
DefaultDirName={autopf}\AudioRecorder
DefaultGroupName=Audio Recorder
OutputBaseFilename=AudioRecorder-Setup
Compression=lzma
SolidCompression=yes
PrivilegesRequired=admin
ArchitecturesInstallIn64BitMode=x64

[Files]
; Ajuste o caminho abaixo para a pasta real do seu projeto
Source: "C:\caminho\para\audio-rec\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: ".git\*, .github\*, *.ps1, installer.iss, *.md, install-service.js, uninstall-service.js, public\app.js"

[Dirs]
Name: "{app}\logs"; Permissions: users-modify

[Icons]
Name: "{group}\Audio Recorder"; Filename: "http://localhost:3131"
Name: "{group}\Desinstalar Audio Recorder"; Filename: "{uninstallexe}"

[Run]
; Instala o serviço (silencioso, aguarda terminar)
Filename: "{app}\node\node.exe"; Parameters: "install-service.cjs"; WorkingDir: "{app}"; StatusMsg: "Instalando serviço..."; Flags: runhidden waituntilterminated
; Abre o navegador na porta do app
Filename: "http://localhost:3131"; Flags: shellexec nowait postinstall skipifsilent

[UninstallRun]
; Remove o serviço antes de apagar os arquivos
Filename: "{app}\node\node.exe"; Parameters: "uninstall-service.cjs"; WorkingDir: "{app}"; Flags: runhidden waituntilterminated