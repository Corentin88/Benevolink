/// <reference types="cypress" />

describe('should signin as volunteer', () => {

  it('should logout', () => {
  cy.viewport(1280, 800)
  cy.visit('http://localhost:5173/')
  cy.wait(1000)

  cy.get('a[href="/login"]').contains('Se connecter').click()

  cy.get('input[name="mail"]').type('corentin@gmail.orga')
  cy.get('input[name="password"]').type('12345678')
  cy.get('button[type="submit"]').contains('Se connecter').click()

  // Ouvre le dropdown
  cy.get('[data-cy="profile-dropdown"]').click()

  // Clique sur Déconnexion
  cy.get('[data-cy="logout-button"]').click()
  cy.url().should('include', '/')

  // Vérifie qu'on est bien déconnecté
  cy.get('[data-cy="login-button"]').should('be.visible')
})

})
