import { IsEmail, IsStrongPassword } from "class-validator";


export class LoginDto {
    @IsEmail()
    mail: string;
    @IsStrongPassword({
        minLength: 8,
        minLowercase: 0,
        minUppercase: 0,
        minNumbers: 0,
        minSymbols: 0,
    })
    password: string;
}