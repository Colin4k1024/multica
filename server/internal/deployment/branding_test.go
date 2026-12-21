package deployment

import (
	"fmt"
	"strings"
	"testing"
)

func TestBrandDisplayDoesNotInterpretNameAsFormatOrHTML(t *testing.T) {
	previous := config
	t.Cleanup(func() { config = previous })
	config.Name = "Example & 100%"
	if got := fmt.Sprintf(FormatText("Multica: %s"), "user Multica content"); got != "Example & 100%: user Multica content" {
		t.Fatal(got)
	}
	if got := fmt.Sprintf(FormatHTMLText("<b>Multica</b> %s"), "report"); got != "<b>Example &amp; 100%</b> report" {
		t.Fatal(got)
	}
	if got := Text("Open Multica"); got != "Open Example & 100%" {
		t.Fatal(got)
	}
	config.Identity.URLScheme = "example"
	if URLScheme() != "example" {
		t.Fatal(URLScheme())
	}
	if !strings.Contains(HTMLText("<title>Multica</title>"), "&amp;") {
		t.Fatal("HTML name was not escaped")
	}
}
