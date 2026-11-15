import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { Response } from 'express';
import { UserService } from 'src/user/user.service';



@Injectable()
export class AuthService {

    constructor(
        private readonly userService: UserService,
        private readonly jwtService: JwtService
    )
    {}

    async hash(data: string): Promise<string> {
        return argon2.hash(data);
    }


    async compare(hashed: string, notHashed: string): Promise<boolean> {
        return argon2.verify(hashed, notHashed)
    }

    async extractTokenFromCookie(cookie: string | null): Promise<string | undefined> {
        if (!cookie) throw new Error('No cookie found')

        const cookies = cookie.split(';');
        for (const c of cookies) {
            const [key, value] = c.trim().split('=');
            if (key === 'refresh_token') return value;
        }
        return undefined;
    }

/*
    async extractTokenFromCookie(cookie: string | null): Promise<string | undefined> {
        if (!cookie) throw new Error

        const [key, token] = cookie.split("=")

        return key === "refresh_token" ? token : undefined
    }
*/
    async insertCookie(name: string, cookie: string, response: Response): Promise<Response> {
        response.cookie(name, cookie,
            {
                maxAge: 3600000 * 24 * 7,
                path: '/auth',
                sameSite: process.env.COOKIE_SAME_SITE as 'strict' | 'none' || 'strict',
                secure: process.env.COOKIE_SECURE === 'true',
                httpOnly: true,
                // signed: true,
                // domain: "monSite.com"
            })
            return response
    }

    async _createUserTokens(payload): Promise<{ accessToken: string, refreshToken: string }> {

    const accessToken = await this.jwtService.signAsync(payload,
        { expiresIn: process.env.TIME_ACCESS_TOKEN as any, algorithm: "HS256" })
    const refreshToken = await this.jwtService.signAsync(payload,
        { expiresIn: process.env.TIME_REFRESH_TOKEN as any, algorithm: "HS256", secret: process.env.REFRESH_SECRET_KEY})

    const hashedToken = await this.hash(refreshToken)
    await this.userService.update(payload.userId, { refreshToken: hashedToken })

    return {
      accessToken,
      refreshToken
    }
  }

    async logout(userId: number): Promise<void> {
        await this.userService.update(userId, { refreshToken: "" })
    }
}
