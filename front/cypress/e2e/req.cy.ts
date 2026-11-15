/// <reference types="cypress" />

const BASE_URL = 'http://localhost:5173'

/* =======================================================
   🔓 TESTS SANS AUTHENTIFICATION
======================================================= */

describe('Routes - NOT AUTHENTICATED', () => {

  it('should access all public routes', () => {

    cy.visit(BASE_URL + '/')
    cy.url().should('eq', BASE_URL + '/')

    cy.visit(BASE_URL + '/login')
    cy.url().should('include', '/login')

    cy.visit(BASE_URL + '/choose-signup')
    cy.url().should('include', '/choose-signup')

    cy.visit(BASE_URL + '/auth/signup')
    cy.url().should('include', '/auth/signup')

    cy.visit(BASE_URL + '/geo-localisation')
    cy.url().should('include', '/geo-localisation')

  })


  it('should access dynamic routes (public)', () => {

    cy.visit(BASE_URL + '/club/2')
    cy.url().should('include', '/club/2')
    cy.wait(1000)
    cy.visit(BASE_URL + '/event/2')
    cy.url().should('include', '/event/2')

  })
  it('should block protected routes (organisator/admin)', () => {

    cy.visit(BASE_URL + '/club/create')
    cy.url().should('not.include', '/club/create')
    cy.wait(1000)
    cy.url().should('include', '/login')

    cy.visit(BASE_URL + '/club/1/edit')
    cy.url().should('not.include', '/club/1/edit')
    cy.wait(1000)
    cy.url().should('include', '/login')

    cy.visit(BASE_URL + '/club/list/1')
    cy.url().should('not.include', '/club/list/1')
    cy.wait(1000)
    cy.url().should('include', '/login')

    cy.visit(BASE_URL + '/event/create')
    cy.url().should('not.include', '/event/create')
    cy.wait(1000)
    cy.url().should('include', '/login')

    cy.visit(BASE_URL + '/event/1/edit')
    cy.url().should('not.include', '/event/1/edit')
    cy.wait(1000)
    cy.url().should('include', '/login')

  })

  it('should block volunteer routes', () => {

    cy.visit(BASE_URL + '/profile-benevole')
    cy.url().should('not.include', '/profile-benevole')
    cy.wait(1000)
    cy.url().should('include', '/login')

    cy.visit(BASE_URL + '/profile-benevole/create')
    cy.url().should('not.include', '/profile-benevole/create')
    cy.wait(1000)
    cy.url().should('include', '/login')

  })
  it('should go to 404 for unknown route', () => {

    cy.visit(BASE_URL + '/random-route')
    cy.wait(1000)

    cy.url().should('include', '/random-route')


  })





  it('should login as organisator', () => {
    cy.viewport(1280, 800)
    cy.session('organisator', () => {
      cy.request({
        method: 'POST',
        url: 'http://localhost:3000/auth/login',
        body: {
          mail: 'corentin@gmail.orga',
          password: '12345678'
        },
      })
    })
    cy.visit(BASE_URL + '/club/create')
    cy.url().should('include', '/club/create')

    cy.visit(BASE_URL + '/club/1/edit')
    cy.url().should('include', '/club/1/edit')

    cy.visit(BASE_URL + '/club/list/4')
    cy.url().should('include', '/club/list/4')

    cy.visit(BASE_URL + '/event/create')
    cy.url().should('include', '/event/create')

    cy.visit(BASE_URL + '/event/1/edit')
    cy.url().should('include', '/event/1/edit')

  })

})
