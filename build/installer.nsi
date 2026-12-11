; Solar Sandbox - jednoplikowy instalator Windows (NSIS 3, Unicode).
; Budowanie: tools/make-installer.sh (makensis, dziala tez na Linuksie).
; Instaluje per-uzytkownik (bez uprawnien administratora) do
; %LOCALAPPDATA%\Programs\Solar Sandbox - tak samo jak dawny Install-SolarSandbox.bat,
; wiec aktualizuje istniejace instalacje. Dane uzytkownika (%APPDATA%) zostaja.

Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef APPDIR
  !error "Podaj -DAPPDIR=<sciezka do 'Solar Sandbox-win32-x64'>"
!endif
!ifndef OUTFILE
  !define OUTFILE "SolarSandbox-Setup.exe"
!endif

!define APPNAME "Solar Sandbox"
!define EXENAME "Solar Sandbox.exe"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SolarSandbox"

Name "${APPNAME} ${VERSION}"
OutFile "${OUTFILE}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
BrandingText "${APPNAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1045 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1045 "FileDescription" "Instalator ${APPNAME}"
VIAddVersionKey /LANG=1045 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1045 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1045 "LegalCopyright" "Solar Sandbox"

!include "MUI2.nsh"
!include "FileFunc.nsh"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXENAME}"
!define MUI_FINISHPAGE_RUN_TEXT "Uruchom Solar Sandbox"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Polish"

Function CloseApp
  ; Zamknij uruchomiona aplikacje, inaczej pliki sa zablokowane.
  nsExec::Exec 'taskkill /im "${EXENAME}" /f'
  Pop $0
  Sleep 800
FunctionEnd

Function un.CloseApp
  nsExec::Exec 'taskkill /im "${EXENAME}" /f'
  Pop $0
  Sleep 800
FunctionEnd

Section "Solar Sandbox" SecMain
  SectionIn RO
  Call CloseApp
  ; Czysta instalacja programu (stare pliki Electrona nie moga zostac).
  ; Zapisane symulacje i ustawienia sa w %APPDATA%, nie tutaj.
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r "${APPDIR}\*.*"
  IfFileExists "$INSTDIR\${EXENAME}" +3 0
    MessageBox MB_ICONSTOP "Nie udalo sie zapisac plikow programu w$\r$\n$INSTDIR$\r$\n$\r$\nByc moze antywirus zablokowal instalacje."
    Abort

  WriteUninstaller "$INSTDIR\Odinstaluj.exe"

  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0 SW_SHOWNORMAL "" "Solar Sandbox - symulator Ukladu Slonecznego"
  CreateShortcut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0 SW_SHOWNORMAL "" "Solar Sandbox - symulator Ukladu Slonecznego"

  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "Solar Sandbox"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${EXENAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Odinstaluj.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINSTKEY}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  Call un.CloseApp
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTKEY}"
SectionEnd
