; Vandirium installer, plain NSIS script
!include "MUI2.nsh"

Name "Vandirium"
OutFile "Vandirium-Setup-1.1.0.exe"
InstallDir "$PROGRAMFILES\Vandirium"
InstallDirRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vandirium" "InstallLocation"
RequestExecutionLevel admin
Icon "vandirium-desktop\Vandirium.ico"
UninstallIcon "vandirium-desktop\Vandirium.ico"

!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "vandirium-desktop\release-build\Vandirium-win32-x64\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\Vandirium"
  CreateShortcut "$SMPROGRAMS\Vandirium\Vandirium.lnk" "$INSTDIR\Vandirium.exe" "" "$INSTDIR\Vandirium.exe" 0
  CreateShortcut "$DESKTOP\Vandirium.lnk" "$INSTDIR\Vandirium.exe" "" "$INSTDIR\Vandirium.exe" 0
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vandirium" "DisplayName" "Vandirium"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vandirium" "Publisher" "MeowSamOPDZN Studio"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vandirium" "UninstallString" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vandirium" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vandirium" "DisplayIcon" "$INSTDIR\Vandirium.exe"
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\Vandirium\Vandirium.lnk"
  Delete "$DESKTOP\Vandirium.lnk"
  RMDir "$SMPROGRAMS\Vandirium"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vandirium"
SectionEnd
