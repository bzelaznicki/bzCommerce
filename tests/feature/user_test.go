package feature_test

import (
	"testing"

	"go.laravel.com/db"

	"app/database/factories"
	"app/tests"
)

func TestUsersGetULIDKeysAndAreActiveByDefault(t *testing.T) {
	client := tests.New(t)

	user := client.Create(factories.User)

	if len(user.ID) != 26 {
		t.Fatalf("user.ID = %q, want a 26-character ULID", user.ID)
	}
	client.AssertDatabaseHas("users", db.Values{"id": user.ID, "is_active": true, "is_admin": false, "disabled_at": nil})
}

func TestInactiveUsersAreStoredAsInactive(t *testing.T) {
	client := tests.New(t)

	user := client.Create(factories.User.State(factories.Inactive))

	client.AssertDatabaseHas("users", db.Values{"id": user.ID, "is_active": false})
	client.AssertDatabaseMissing("users", db.Values{"id": user.ID, "disabled_at": nil})
}

func TestAdminUsersAreStoredAsAdmins(t *testing.T) {
	client := tests.New(t)

	user := client.Create(factories.User.State(factories.Admin))

	client.AssertDatabaseHas("users", db.Values{"id": user.ID, "is_admin": true})
}
