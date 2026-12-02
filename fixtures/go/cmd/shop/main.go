package main

import (
	"context"
	"fmt"
	"log"
	"os"

	"example.org/shop/store"
)

func main() {
	orders, err := store.Open(context.Background(), os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	order, err := orders.Find(context.Background(), store.MustRef(os.Args[1]))
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(order.Total)
}
