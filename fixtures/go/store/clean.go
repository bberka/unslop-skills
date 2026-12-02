// Package store keeps orders in Postgres.
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"sync"
)

// ErrNotFound reports that no order has the requested id.
var ErrNotFound = errors.New("order not found")

var orderRef = regexp.MustCompile(`^ORD-\d{6}$`)

// Order is one placed order. Total is in cents.
type Order struct {
	ID    string
	Total int64
}

// Orders reads and writes orders. The zero value is not usable; build one with Open.
type Orders struct {
	db    *sql.DB
	cache sync.Map
}

// Open connects to the database at dsn and checks that it answers.
func Open(ctx context.Context, dsn string) (*Orders, error) {
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", dsn, err)
	}
	if err := db.PingContext(ctx); err != nil {
		return nil, fmt.Errorf("ping: %w", err)
	}
	return &Orders{db: db}, nil
}

// MustRef panics when ref is not an order reference. It is for package-level tables of known refs.
func MustRef(ref string) string {
	if !orderRef.MatchString(ref) {
		panic(fmt.Sprintf("store: bad order ref %q", ref))
	}
	return ref
}

// Find returns the order with the given id, or ErrNotFound.
func (o *Orders) Find(ctx context.Context, id string) (Order, error) {
	if cached, ok := o.cache.Load(id); ok {
		order, _ := cached.(Order)
		return order, nil
	}
	var order Order
	err := o.db.QueryRowContext(ctx, `SELECT id, total FROM orders WHERE id = $1`, id).Scan(&order.ID, &order.Total)
	if errors.Is(err, sql.ErrNoRows) {
		return Order{}, ErrNotFound
	}
	if err != nil {
		return Order{}, fmt.Errorf("find order %s: %w", id, err)
	}
	o.cache.Store(id, order)
	return order, nil
}

// Export writes one file per order under dir. Each file is closed before the next opens.
func (o *Orders) Export(dir string, orders []Order) error {
	for _, order := range orders {
		err := func() error {
			f, err := os.Create(dir + "/" + order.ID)
			if err != nil {
				return err
			}
			defer f.Close()
			_, err = fmt.Fprintf(f, "%d\n", order.Total)
			return err
		}()
		if err != nil {
			return fmt.Errorf("export %s: %w", order.ID, err)
		}
	}
	return nil
}

// Drain reads r to the end, so the connection behind it can be reused.
func Drain(r io.Reader) error {
	// The server sends at most 64 KB after an error, so reading it all is cheap.
	_, err := io.Copy(io.Discard, r)
	if err == io.EOF {
		return nil
	}
	return err
}
