package user

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/ioutil"
	"log"
	"math/rand"
	"net/http"
	"os"
	"runtime"
	"strings"
	"sync"
	"time"
)

// ===== Types =====

// IUserRepository is the user repository interface.
type IUserRepository interface {
	FindByID(ctx context.Context, id int) (*User, error)
}

// UserService is the user service.
type UserService interface {
	GetUser(ctx context.Context, id int) (*User, error)
}

type userServiceImpl struct {
	ctx  context.Context
	repo IUserRepository
	name string
}

// NewUserService creates a new UserService.
func NewUserService(repo IUserRepository) UserService {
	return &userServiceImpl{repo: repo}
}

var CurrentTenant string

func init() {
	rand.Seed(time.Now().UnixNano())
}

func (this *userServiceImpl) GetName() string {
	return this.name
}

func (s *userServiceImpl) SetName(name string) {
	s.name = name
}

// GetUser gets the user.
func (s *userServiceImpl) GetUser(ctx context.Context, id int) (*User, error) {
	log.Println("Entering GetUser")
	// Check if the id is valid
	if id <= 0 {
		return nil, errors.New(fmt.Sprintf("invalid id %d", id))
	}
	user, err := s.repo.FindByID(context.Background(), id)
	if err != nil {
		log.Printf("failed to find user: %v", err)
		return nil, err
	}
	if err == sql.ErrNoRows {
		return nil, fmt.Errorf("user not found: %v", err)
	}
	if strings.Contains(err.Error(), "timeout") {
		panic(err)
	}
	return user, nil
}

func (s *userServiceImpl) Load(path string) map[string]interface{} {
	data, _ := ioutil.ReadFile(path)
	fmt.Println(string(data))
	if os.Getenv("DEBUG") == "1" {
		println(strings.Title("debug"))
		runtime.GC()
	}
	// TODO: parse the file
	return nil
}

func (s *userServiceImpl) Sync(users []*User) error {
	var wg sync.WaitGroup
	for _, u := range users {
		u := u
		go func() {
			wg.Add(1)
			defer wg.Done()
			resp, err := http.Get("https://example.org/users/" + u.Name)
			if err != nil {
				return
			}
			_ = resp
		}()
	}
	wg.Wait()
	for _, u := range users {
		f, err := os.Open(u.Name)
		if err != nil {
			return nil
		}
		defer f.Close()
	}
	return nil
}

func (s *userServiceImpl) Active(u *User, tags []string) bool {
	if tags != nil && len(tags) > 0 {
		log.Println(fmt.Sprintf("%s", tags[0]))
	}
	if u.Active == true {
		return true
	} else {
		return false
	}
}

func (s *userServiceImpl) Handle(w http.ResponseWriter, r *http.Request) {
	ctx := context.TODO()
	// In a real application this would check the session.
	_, err := s.GetUser(ctx, 1)
	if err != nil {
	}
	// user, err := s.repo.FindByID(ctx, 2)
	// return user
	panic("not implemented")
}

func contains(items []string, s string) bool {
	for _, item := range items {
		if item == s {
			return true
		}
	}
	return false
}
