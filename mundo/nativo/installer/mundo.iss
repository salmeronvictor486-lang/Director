; Instalador de Mundo para Windows (Inno Setup 6).
; Lo compila el CI:  ISCC.exe /DAppVersion=1.0.0 installer\mundo.iss
; Instala solo para el usuario (sin permisos de administrador) en
; %LOCALAPPDATA%\Programs\Mundo, crea el acceso del menú Inicio y se puede
; desinstalar desde «Aplicaciones instaladas». El instalador se puede borrar después.

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif

[Setup]
AppId={{8F3C2A51-6B7D-4E2A-9C1F-4D5E6A7B8C90}
AppName=Mundo
AppVersion={#AppVersion}
AppVerName=Mundo {#AppVersion}
AppPublisher=Mundo
AppComments=Explorador de archivos rápido, visual y personalizable
VersionInfoVersion={#AppVersion}
VersionInfoDescription=Instalador de Mundo
DefaultDirName={autopf}\Mundo
DefaultGroupName=Mundo
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=Mundo-Setup
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\Mundo.exe
UninstallDisplayName=Mundo
WizardStyle=modern
Compression=lzma2/ultra64
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
ChangesAssociations=yes

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "Crear un acceso directo en el escritorio"; GroupDescription: "Accesos directos:"
Name: "contextmenu"; Description: "Añadir «Abrir en Mundo» al menú contextual de las carpetas"; GroupDescription: "Integración con Windows:"

[Files]
Source: "..\target\release\Mundo.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Mundo"; Filename: "{app}\Mundo.exe"; Comment: "Explorador de archivos"
Name: "{autodesktop}\Mundo"; Filename: "{app}\Mundo.exe"; Tasks: desktopicon

[Registry]
; clic derecho sobre una carpeta
Root: HKA; Subkey: "Software\Classes\Directory\shell\Mundo"; ValueType: string; ValueData: "Abrir en Mundo"; Flags: uninsdeletekey; Tasks: contextmenu
Root: HKA; Subkey: "Software\Classes\Directory\shell\Mundo"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\Mundo.exe,0"; Tasks: contextmenu
Root: HKA; Subkey: "Software\Classes\Directory\shell\Mundo\command"; ValueType: string; ValueData: """{app}\Mundo.exe"" ""%1"""; Tasks: contextmenu
; clic derecho en el fondo de una carpeta abierta
Root: HKA; Subkey: "Software\Classes\Directory\Background\shell\Mundo"; ValueType: string; ValueData: "Abrir en Mundo"; Flags: uninsdeletekey; Tasks: contextmenu
Root: HKA; Subkey: "Software\Classes\Directory\Background\shell\Mundo"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\Mundo.exe,0"; Tasks: contextmenu
Root: HKA; Subkey: "Software\Classes\Directory\Background\shell\Mundo\command"; ValueType: string; ValueData: """{app}\Mundo.exe"" ""%V"""; Tasks: contextmenu
; clic derecho sobre una unidad
Root: HKA; Subkey: "Software\Classes\Drive\shell\Mundo"; ValueType: string; ValueData: "Abrir en Mundo"; Flags: uninsdeletekey; Tasks: contextmenu
Root: HKA; Subkey: "Software\Classes\Drive\shell\Mundo"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\Mundo.exe,0"; Tasks: contextmenu
Root: HKA; Subkey: "Software\Classes\Drive\shell\Mundo\command"; ValueType: string; ValueData: """{app}\Mundo.exe"" ""%1"""; Tasks: contextmenu

[Run]
Filename: "{app}\Mundo.exe"; Description: "Abrir Mundo ahora"; Flags: nowait postinstall skipifsilent
