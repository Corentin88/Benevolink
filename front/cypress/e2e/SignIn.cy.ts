/// <reference types="cypress" />

describe('should signin as volunteer', () => {
    it('should navigate to signin page', () => {
    cy.viewport(1280, 800)
    cy.visit('http://localhost:5173/')
    cy.wait(1000)
    cy.get('[data-cy="login-button"]').contains('Se connecter').click()
    cy.wait(1000)
  })
   it ('should have error message when submitting form with invalid email', () => {
    cy.viewport(1280, 800)
    cy.visit('http://localhost:5173/login')
    cy.wait(1000)
    cy.get('input[name="mail"]').type('john.doeexample.com')
   // cy.wait(1000)
    cy.get('input[name="password"]').type('password')
   // cy.wait(1000)
    cy.get('button[type="submit"]').contains('Se connecter').click()
   // cy.wait(1000)
    cy.get('span.text-red-500').should('be.visible')
})
   it ('should have error message when submitting form with invalid password', () => {
    cy.viewport(1280, 800)
    cy.visit('http://localhost:5173/login')
    cy.wait(1000)
    cy.get('input[name="mail"]').type('john.doe@example.com')
   // cy.wait(1000)
    cy.get('input[name="password"]').type('passwor')
   // cy.wait(1000)
    cy.get('button[type="submit"]').contains('Se connecter').click()
   // cy.wait(1000)
    cy.get('span.text-red-500').should('be.visible')
})
it('should navigate to signin page', () => {
    cy.viewport(1280, 800)
    cy.visit('http://localhost:5173/')
    cy.wait(1000)
    cy.get('a[href="/login"]').contains('Se connecter').click()
    cy.wait(1000)
    cy.get('a[href="/Choose-signup"]').contains('S\'inscrire').click()
  })

})
