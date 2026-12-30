export default class CustomException extends Error {
    exceptionType: ExceptionType;
    data?: unknown;
    constructor(msg: string, excpetionType: ExceptionType, data?: unknown) {
        super(msg);
        this.exceptionType = excpetionType;
        this.data = data;
    }
}

export enum ExceptionType {
    LoadDataException,
    SaveDataException,
    NullValueException,
    UniformIssuedException,
    UnauthorizedException,
    UnauthenticatedException,
    InactiveException,
    InUseException,
    OverCapacityException,
    PasswordChangeRequiredException,
    StepUpRequiredException,
}

export class UnauthorizedException extends CustomException {
    constructor(msg: string) {
        super(msg, ExceptionType.UnauthorizedException);
    }
}

export class UnauthenticatedException extends CustomException {
    constructor() {
        super('User not logged in', ExceptionType.UnauthenticatedException);
    }
}

/**
 * Thrown by genericSAValidator while the user has to change the password (`changePasswordOnLogin`, #509):
 * only actions that opt in with `allowWhenPasswordChangeRequired` may run. HTTP equivalent: 403 PasswordChangeRequired.
 */
export class PasswordChangeRequiredException extends CustomException {
    constructor() {
        super('Password change required', ExceptionType.PasswordChangeRequiredException);
    }
}
