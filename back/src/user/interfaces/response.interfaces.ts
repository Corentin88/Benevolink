
export interface IResponse<T> {
    data: T,
    message: string,
    timestamp: Date,
    route : string,
    url : string
}
