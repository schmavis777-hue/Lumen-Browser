; Lumen Browser - bei Windows als Browser und PDF-Viewer anmelden.
; Danach erscheint Lumen in Einstellungen > Apps > Standard-Apps und im "Oeffnen mit"-Menue.
; Dieselben Eintraege schreibt die App selbst (Einstellungen > Standard-Apps), siehe src/main/defaults.js.

!macro lumenRegisterProg PROG DESC
  WriteRegStr HKCU "Software\Classes\${PROG}" "" "${DESC}"
  WriteRegStr HKCU "Software\Classes\${PROG}" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\${PROG}\Application" "ApplicationName" "Lumen Browser"
  WriteRegStr HKCU "Software\Classes\${PROG}\Application" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\${PROG}\Application" "ApplicationCompany" "Lumen"
  WriteRegStr HKCU "Software\Classes\${PROG}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\${PROG}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro customInstall
  !insertmacro lumenRegisterProg "LumenHTML" "Lumen Browser HTML-Dokument"
  !insertmacro lumenRegisterProg "LumenPDF" "Lumen PDF-Dokument"

  StrCpy $0 "Software\Clients\StartMenuInternet\Lumen Browser"
  WriteRegStr HKCU "$0" "" "Lumen Browser"
  WriteRegStr HKCU "$0\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "$0\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  WriteRegStr HKCU "$0\Capabilities" "ApplicationName" "Lumen Browser"
  WriteRegStr HKCU "$0\Capabilities" "ApplicationDescription" "Lumen - eigener Browser mit Lumen Player, News und PDF-Viewer"
  WriteRegStr HKCU "$0\Capabilities" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "$0\Capabilities\StartMenu" "StartMenuInternet" "Lumen Browser"
  WriteRegStr HKCU "$0\Capabilities\URLAssociations" "http" "LumenHTML"
  WriteRegStr HKCU "$0\Capabilities\URLAssociations" "https" "LumenHTML"
  WriteRegStr HKCU "$0\Capabilities\FileAssociations" ".htm" "LumenHTML"
  WriteRegStr HKCU "$0\Capabilities\FileAssociations" ".html" "LumenHTML"
  WriteRegStr HKCU "$0\Capabilities\FileAssociations" ".shtml" "LumenHTML"
  WriteRegStr HKCU "$0\Capabilities\FileAssociations" ".xht" "LumenHTML"
  WriteRegStr HKCU "$0\Capabilities\FileAssociations" ".xhtml" "LumenHTML"
  WriteRegStr HKCU "$0\Capabilities\FileAssociations" ".svg" "LumenHTML"
  WriteRegStr HKCU "$0\Capabilities\FileAssociations" ".webp" "LumenHTML"
  WriteRegStr HKCU "$0\Capabilities\FileAssociations" ".pdf" "LumenPDF"
  WriteRegStr HKCU "Software\RegisteredApplications" "Lumen Browser" "Software\Clients\StartMenuInternet\Lumen Browser\Capabilities"

  WriteRegStr HKCU "Software\Classes\.htm\OpenWithProgids" "LumenHTML" ""
  WriteRegStr HKCU "Software\Classes\.html\OpenWithProgids" "LumenHTML" ""
  WriteRegStr HKCU "Software\Classes\.shtml\OpenWithProgids" "LumenHTML" ""
  WriteRegStr HKCU "Software\Classes\.xht\OpenWithProgids" "LumenHTML" ""
  WriteRegStr HKCU "Software\Classes\.xhtml\OpenWithProgids" "LumenHTML" ""
  WriteRegStr HKCU "Software\Classes\.svg\OpenWithProgids" "LumenHTML" ""
  WriteRegStr HKCU "Software\Classes\.webp\OpenWithProgids" "LumenHTML" ""
  WriteRegStr HKCU "Software\Classes\.pdf\OpenWithProgids" "LumenPDF" ""

  ; Explorer ueber die neuen Zuordnungen informieren
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\LumenHTML"
  DeleteRegKey HKCU "Software\Classes\LumenPDF"
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Lumen Browser"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Lumen Browser"
  DeleteRegValue HKCU "Software\Classes\.htm\OpenWithProgids" "LumenHTML"
  DeleteRegValue HKCU "Software\Classes\.html\OpenWithProgids" "LumenHTML"
  DeleteRegValue HKCU "Software\Classes\.shtml\OpenWithProgids" "LumenHTML"
  DeleteRegValue HKCU "Software\Classes\.xht\OpenWithProgids" "LumenHTML"
  DeleteRegValue HKCU "Software\Classes\.xhtml\OpenWithProgids" "LumenHTML"
  DeleteRegValue HKCU "Software\Classes\.svg\OpenWithProgids" "LumenHTML"
  DeleteRegValue HKCU "Software\Classes\.webp\OpenWithProgids" "LumenHTML"
  DeleteRegValue HKCU "Software\Classes\.pdf\OpenWithProgids" "LumenPDF"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
