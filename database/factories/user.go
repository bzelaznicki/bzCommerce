package factories

import (
	"go.laravel.com/factory"

	"app/models"
)

var User = factory.New(func(fake *factory.Faker) models.User {
	return models.User{
		Name:            fake.Name(),
		Email:           fake.Unique().Email(),
		EmailVerifiedAt: new(fake.Now()),
		IsAdmin:         false,
		IsActive:        true,
		Password:        fake.Password(),
	}
})

func Admin(_ *factory.Faker, user *models.User) {
	user.IsAdmin = true
}

func Inactive(fake *factory.Faker, user *models.User) {
	user.IsActive = false
	user.DisabledAt = new(fake.Now())
}

func Unverified(_ *factory.Faker, user *models.User) {
	user.EmailVerifiedAt = nil
}
