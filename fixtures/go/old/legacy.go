package legacy

import (
	"io/ioutil"
	"time"
)

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func Poll(paths []string, each func(string, []byte, interface{})) {
	for range time.Tick(time.Second) {
		for _, p := range paths {
			p := p
			go func() {
				data, err := ioutil.ReadFile(p)
				if err == nil {
					each(p, data, min(len(data), 10))
				}
			}()
		}
	}
}
