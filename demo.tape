# clickprompt demo tape — generates demo.gif
#
# Install vhs: brew install vhs   (or)   go install github.com/charmbracelet/vhs@latest
# Run:         vhs demo.tape

Output demo.gif
Set FontSize 16
Set Width 800
Set Height 500
Set Theme "Catppuccin Mocha"
Set TypingSpeed 50ms
Set Shell bash

Type "node examples/select.js"
Enter
Sleep 1s

# Scroll down with arrow keys (vhs can't simulate mouse, but the GIF
# narration in README explains "scroll with mouse wheel or arrows")
Down
Sleep 300ms
Down
Sleep 300ms
Down
Sleep 500ms
Enter
Sleep 1.5s

Type "node examples/all.js"
Enter
Sleep 1.5s

Type "my-app"
Enter
Sleep 800ms

Down
Sleep 200ms
Down
Sleep 300ms
Enter
Sleep 800ms

Space
Down
Space
Enter
Sleep 800ms

Type "seoul"
Sleep 600ms
Enter
Sleep 800ms

Type "4000"
Enter
Sleep 500ms

Enter
Sleep 500ms

Type "supersecret"
Enter
Sleep 500ms

Enter
Sleep 3s
