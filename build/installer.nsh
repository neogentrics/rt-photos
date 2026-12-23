; Extra installer steps (electron-builder includes this file into the NSIS installer, in both builds).
; An unsupported Windows is turned away before anything is written (the shared system check, recon-core).
!include "${PROJECT_DIR}\src\renderer\shared-core\system-check\system-check.nsh"
!macro preInit
  !insertmacro reconSystemCheck
!macroend
