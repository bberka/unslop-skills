package domain

import (
	"database/sql"
	"net/http"

	"github.com/gin-gonic/gin"
)

// Order is a placed order.
type Order struct {
	ID   int
	Note sql.NullString
}

func (o Order) Write(c *gin.Context) {
	c.JSON(http.StatusOK, o)
}
