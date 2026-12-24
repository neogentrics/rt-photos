; Extra installer steps (electron-builder includes this file into the NSIS installer, in both builds).
; An unsupported Windows is turned away before anything is written (the shared system check, recon-core).
!include "${PROJECT_DIR}\src\renderer\shared-core\system-check\system-check.nsh"
!macro preInit
  !insertmacro reconSystemCheck
!macroend

; RT Photos is listed under "Open with" and in Windows' Default Apps for the kinds it opens. Nothing here makes it
; anyone's default: only the OpenWithProgids list is written, never the kind's own value (electron-builder's
; fileAssociations would take the kind over). Per person (HKCU), and taken out again by the uninstaller.
!define RT_PROGID "${APP_ID}.picture"
!define RT_CAPS "Software\Recon Towers\${APP_ID}\Capabilities"

!macro rtAddKind EXT
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "${RT_PROGID}" ""
  WriteRegStr HKCU "${RT_CAPS}\FileAssociations" ".${EXT}" "${RT_PROGID}"
!macroend
!macro rtRemoveKind EXT
  DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "${RT_PROGID}"
!macroend
!macro rtKinds _rtEach
  !insertmacro ${_rtEach} "jpg"
  !insertmacro ${_rtEach} "jpeg"
  !insertmacro ${_rtEach} "jpe"
  !insertmacro ${_rtEach} "jfif"
  !insertmacro ${_rtEach} "png"
  !insertmacro ${_rtEach} "apng"
  !insertmacro ${_rtEach} "gif"
  !insertmacro ${_rtEach} "webp"
  !insertmacro ${_rtEach} "avif"
  !insertmacro ${_rtEach} "jxl"
  !insertmacro ${_rtEach} "bmp"
  !insertmacro ${_rtEach} "dib"
  !insertmacro ${_rtEach} "ico"
  !insertmacro ${_rtEach} "cur"
  !insertmacro ${_rtEach} "svg"
  !insertmacro ${_rtEach} "heic"
  !insertmacro ${_rtEach} "heif"
  !insertmacro ${_rtEach} "tif"
  !insertmacro ${_rtEach} "tiff"
  !insertmacro ${_rtEach} "qoi"
  !insertmacro ${_rtEach} "tga"
  !insertmacro ${_rtEach} "icb"
  !insertmacro ${_rtEach} "vda"
  !insertmacro ${_rtEach} "vst"
  !insertmacro ${_rtEach} "pbm"
  !insertmacro ${_rtEach} "pgm"
  !insertmacro ${_rtEach} "ppm"
  !insertmacro ${_rtEach} "pnm"
  !insertmacro ${_rtEach} "pam"
  !insertmacro ${_rtEach} "cr2"
  !insertmacro ${_rtEach} "cr3"
  !insertmacro ${_rtEach} "nef"
  !insertmacro ${_rtEach} "nrw"
  !insertmacro ${_rtEach} "arw"
  !insertmacro ${_rtEach} "dng"
  !insertmacro ${_rtEach} "raf"
  !insertmacro ${_rtEach} "orf"
  !insertmacro ${_rtEach} "rw2"
  !insertmacro ${_rtEach} "pef"
  !insertmacro ${_rtEach} "srw"
  !insertmacro ${_rtEach} "psd"
  !insertmacro ${_rtEach} "psb"
  !insertmacro ${_rtEach} "kra"
  !insertmacro ${_rtEach} "ora"
  !insertmacro ${_rtEach} "sketch"
  !insertmacro ${_rtEach} "procreate"
  !insertmacro ${_rtEach} "icns"
  !insertmacro ${_rtEach} "hdr"
  !insertmacro ${_rtEach} "exr"
  !insertmacro ${_rtEach} "dds"
!macroend

!macro customInstall
  WriteRegStr HKCU "Software\Classes\${RT_PROGID}" "" "Picture"
  WriteRegStr HKCU "Software\Classes\${RT_PROGID}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\${RT_PROGID}\Application" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "Software\Classes\${RT_PROGID}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr HKCU "${RT_CAPS}" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${RT_CAPS}" "ApplicationDescription" "One safe picture viewer"
  !insertmacro rtKinds rtAddKind
  WriteRegStr HKCU "Software\RegisteredApplications" "${PRODUCT_NAME}" "${RT_CAPS}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  !insertmacro rtKinds rtRemoveKind
  DeleteRegKey HKCU "Software\Classes\${RT_PROGID}"
  DeleteRegValue HKCU "Software\RegisteredApplications" "${PRODUCT_NAME}"
  DeleteRegKey HKCU "Software\Recon Towers\${APP_ID}"
  DeleteRegKey /ifempty HKCU "Software\Recon Towers"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
