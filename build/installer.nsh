!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "app.dulo"
    RMDir /r "$LOCALAPPDATA\dulo-updater"
    Delete "$APPDATA\Dulo\google-login"
    Delete "$APPDATA\Dulo\s3-login"
  ${endif}
!macroend
