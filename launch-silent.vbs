Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = dir
' Ensure ELECTRON_RUN_AS_NODE is cleared in child process environment
Set procEnv = shell.Environment("PROCESS")
On Error Resume Next
procEnv.Remove "ELECTRON_RUN_AS_NODE"
On Error GoTo 0
shell.Run "node """ & dir & "\inject.js"" --launch --relaunch", 0, True
shell.Run "node """ & dir & "\inject.js"" --watch --replace", 0, False
