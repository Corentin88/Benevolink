import {getDomainStyle } from "../config/DomainStyle"


interface IDomainProps {
    domain : string[],
    displayOne : boolean
}
const ListDomain = ({domain, displayOne} : IDomainProps) => {
    return (
        displayOne ?
            <p
            className={`badge ${getDomainStyle(domain[0])} ml-2 mb-2 p-4 shadow-lg rounded-sm border-none`}
            >
                {domain[0]}
            </p>
        :
            domain.map((domainItem) => (
                <p
                    key={domainItem}
                    className={`badge ${getDomainStyle(domainItem)} ml-2 mb-2 p-4 shadow-lg rounded-sm border-none`}
                >
                    {domainItem}
                </p>
            ))
        )
}

export default ListDomain;
