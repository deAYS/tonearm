; Tonearm keeps its settings, skins and plugins in %APPDATA%\Tonearm. The uninstaller's
; "Delete the application data" box only knows the app id folders, so this removes ours too.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    RmDir /r "$APPDATA\Tonearm"
  ${EndIf}
!macroend
