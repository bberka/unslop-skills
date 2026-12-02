package retry

import "time"

// Policy is the policy.
type Policy struct {
	Attempts int
	Base     time.Duration
}

// Delay returns the delay.
func (p Policy) Delay(attempt int) time.Duration {
	return p.Base << attempt
}

// jitter returns the jitter.
func jitter(d time.Duration) time.Duration {
	return d / 4
}

// Next waits out the delay for the attempt and reports whether another attempt is allowed.
func (p Policy) Next(attempt int) bool {
	if attempt >= p.Attempts {
		return false
	}
	time.Sleep(p.Delay(attempt) + jitter(p.Base))
	return true
}
